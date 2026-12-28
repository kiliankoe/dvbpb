#include "transport.h"
#include <string.h>
#include "message_keys.auto.h"
#include "strings.h"

// Inbox sized for the largest packed response: a 40-stop trip stays under
// 2.5 KB even with worst-case names, a packed board under 1 KB.
#define INBOX_SIZE 3072
#define OUTBOX_SIZE 256

#define ARG_CAP (LINE_CAP + DIR_CAP + 24)
#define QUEUE_DEPTH 4
#define RETRY_MS 250

// The phone ACKs at the transport layer before PebbleKit JS has started, so
// a command sent in that window is dropped without ever reaching a handler.
// Nothing is sent until pkjs answers READY; until it does, keep asking, in
// case its own announcement went out before this app opened its inbox.
#define PROBE_MS 500
#define PROBE_SLOW_MS 3000
#define PROBE_FAST_TRIES 10

typedef struct {
  Cmd cmd;
  uint32_t key;
  bool has_arg;
  char arg[ARG_CAP];
  int lead;  // CMD_SET_REMINDER only
} Request;

static TransportHandlers s_handlers;
// The latest trip asked for; answers to earlier requests can still arrive.
static char s_trip_ref[ARG_CAP];
static Request s_queue[QUEUE_DEPTH];
static int s_queued;
static bool s_in_flight;
static AppTimer *s_retry;

static bool s_phone_ready;
static bool s_probe_in_flight;
static int s_probe_tries;
static AppTimer *s_probe;

// Parsed responses live here rather than on the stack: a trip is a few KB and
// the app callbacks only ever read the one that just arrived.
static Board s_board;
static Stop s_stops[MAX_STOPS];
static TripStop s_trip[MAX_TRIP_STOPS];

typedef struct {
  const char *s;
  size_t len;
} Slice;

// Split [*p, end) on sep. Trailing empty segments are not reported, which on
// this wire only ever means an absent optional field.
static bool next_slice(const char **p, const char *end, char sep, Slice *out) {
  if (*p >= end) return false;
  const char *start = *p;
  const char *q = start;
  while (q < end && *q != sep) q++;
  out->s = start;
  out->len = q - start;
  *p = (q < end) ? q + 1 : end;
  return true;
}

static void copy_slice(char *dst, size_t cap, const Slice *sl) {
  size_t len = sl->len;
  if (len >= cap) {
    len = cap - 1;
    while (len > 0 && (sl->s[len] & 0xc0) == 0x80) len--;  // keep UTF-8 whole
  }
  memcpy(dst, sl->s, len);
  dst[len] = '\0';
}

static int32_t slice_int(const Slice *sl) {
  int32_t v = 0;
  size_t i = 0;
  bool neg = false;
  if (sl->len > 0 && sl->s[0] == '-') {
    neg = true;
    i = 1;
  }
  for (; i < sl->len; i++) {
    if (sl->s[i] < '0' || sl->s[i] > '9') break;
    v = v * 10 + (sl->s[i] - '0');
  }
  return neg ? -v : v;
}

static int32_t tuple_int(Tuple *t) {
  if (!t) return 0;
  if (t->type == TUPLE_INT) {
    switch (t->length) {
      case 1:
        return t->value->int8;
      case 2:
        return t->value->int16;
      default:
        return t->value->int32;
    }
  }
  if (t->type == TUPLE_UINT) {
    switch (t->length) {
      case 1:
        return t->value->uint8;
      case 2:
        return t->value->uint16;
      default:
        return (int32_t)t->value->uint32;
    }
  }
  return 0;
}

static const char *tuple_str(Tuple *t) {
  return (t && t->type == TUPLE_CSTRING) ? t->value->cstring : NULL;
}

// --- sending ---------------------------------------------------------------

static void pump(void);

static void retry_timer(void *ctx) {
  s_retry = NULL;
  pump();
}

static void pump(void) {
  if (!s_phone_ready || s_in_flight || s_probe_in_flight || s_queued == 0)
    return;
  DictionaryIterator *it;
  // The outbox refuses a begin while a previous message is still settling.
  // No callback announces it freeing up, so poll until the send goes through.
  if (app_message_outbox_begin(&it) != APP_MSG_OK) {
    if (!s_retry) s_retry = app_timer_register(RETRY_MS, retry_timer, NULL);
    return;
  }
  const Request *req = &s_queue[0];
  dict_write_int32(it, MESSAGE_KEY_CMD, req->cmd);
  if (req->has_arg) dict_write_cstring(it, req->key, req->arg);
  if (req->cmd == CMD_SET_REMINDER)
    dict_write_int32(it, MESSAGE_KEY_REMINDER, req->lead);
  if (app_message_outbox_send() != APP_MSG_OK) {
    if (!s_retry) s_retry = app_timer_register(RETRY_MS, retry_timer, NULL);
    return;
  }
  s_in_flight = true;
}

static void enqueue_lead(Cmd cmd, uint32_t key, const char *arg, int lead) {
  if (s_queued >= QUEUE_DEPTH) {
    // drop the oldest rather than the newest: a stale refresh matters less
    // than whatever the user just asked for. One in flight has to stay, its
    // ack dequeues the head.
    int oldest = s_in_flight ? 1 : 0;
    memmove(&s_queue[oldest], &s_queue[oldest + 1],
            sizeof(Request) * (QUEUE_DEPTH - 1 - oldest));
    s_queued--;
  }
  Request *req = &s_queue[s_queued++];
  req->cmd = cmd;
  req->key = key;
  req->has_arg = arg != NULL;
  req->lead = lead;
  if (arg) {
    strncpy(req->arg, arg, ARG_CAP - 1);
    req->arg[ARG_CAP - 1] = '\0';
  }
  pump();
}

static void enqueue(Cmd cmd, uint32_t key, const char *arg) {
  enqueue_lead(cmd, key, arg, 0);
}

static void dequeue(void) {
  s_in_flight = false;
  if (s_queued > 0) {
    memmove(&s_queue[0], &s_queue[1], sizeof(Request) * (QUEUE_DEPTH - 1));
    s_queued--;
  }
  pump();
}

static void outbox_sent(DictionaryIterator *it, void *ctx) {
  if (s_probe_in_flight) {
    s_probe_in_flight = false;
    pump();  // held back while the probe was settling
    return;
  }
  dequeue();
}

static void outbox_failed(DictionaryIterator *it, AppMessageResult reason,
                          void *ctx) {
  if (s_probe_in_flight) {
    s_probe_in_flight = false;
    pump();  // until READY this is a no-op and the probe timer tries again
    return;
  }
  // one retry, then drop it rather than stalling the queue
  s_in_flight = false;
  if (reason == APP_MSG_SEND_TIMEOUT || reason == APP_MSG_BUSY) {
    if (!s_retry) s_retry = app_timer_register(RETRY_MS, retry_timer, NULL);
    return;
  }
  dequeue();
}

static void probe_timer(void *ctx) {
  s_probe = NULL;
  if (s_phone_ready) return;
  if (!s_probe_in_flight && !s_in_flight) {
    DictionaryIterator *it;
    if (app_message_outbox_begin(&it) == APP_MSG_OK) {
      dict_write_int32(it, MESSAGE_KEY_READY, 1);
      if (app_message_outbox_send() == APP_MSG_OK) s_probe_in_flight = true;
    }
  }
  s_probe_tries++;
  s_probe = app_timer_register(
      s_probe_tries < PROBE_FAST_TRIES ? PROBE_MS : PROBE_SLOW_MS, probe_timer,
      NULL);
}

// Anything arriving at all means the JS side is up and listening.
static void phone_ready(void) {
  if (s_phone_ready) return;
  s_phone_ready = true;
  if (s_probe) {
    app_timer_cancel(s_probe);
    s_probe = NULL;
  }
  // READY can overtake the ack of the probe that asked for it. The probe stays
  // in flight until then, or its ack would dequeue a command never sent.
  pump();
}

// --- receiving -------------------------------------------------------------

static bool is_outdated(DictionaryIterator *it) {
  const char *ref = tuple_str(dict_find(it, MESSAGE_KEY_TRIP_REF));
  return ref && strcmp(ref, s_trip_ref) != 0;
}

static void parse_times(BoardRow *row, const Slice *field) {
  row->time_count = 0;
  const char *p = field->s;
  const char *end = field->s + field->len;
  Slice t;
  while (row->time_count < MAX_TIMES && next_slice(&p, end, TS, &t)) {
    // each entry is "epoch:flags", then ":delay" in seconds unless on time
    const char *tp = t.s;
    const char *tend = t.s + t.len;
    Slice when, flags, delay;
    if (!next_slice(&tp, tend, ':', &when)) break;
    int32_t bits = next_slice(&tp, tend, ':', &flags) ? slice_int(&flags) : 0;
    DepTime *d = &row->times[row->time_count++];
    d->when = slice_int(&when);
    d->scheduled =
        d->when - (next_slice(&tp, tend, ':', &delay) ? slice_int(&delay) : 0);
    d->cancelled = (bits & FLAG_CANCELLED) != 0;
    d->delayed = (bits & FLAG_DELAYED) != 0;
    d->reminder = (bits & FLAG_REMINDER) != 0;
    d->occupancy = (bits >> OCC_SHIFT) & OCC_MASK;
  }
}

static void handle_board(DictionaryIterator *it) {
  const char *id = tuple_str(dict_find(it, MESSAGE_KEY_STOP_ID));
  const char *name = tuple_str(dict_find(it, MESSAGE_KEY_STOP_NAME));
  const char *rows = tuple_str(dict_find(it, MESSAGE_KEY_ROWS));

  strncpy(s_board.stop_id, id ? id : "", STOP_ID_CAP - 1);
  s_board.stop_id[STOP_ID_CAP - 1] = '\0';
  strncpy(s_board.stop, name ? name : "", BOARD_NAME_CAP - 1);
  s_board.stop[BOARD_NAME_CAP - 1] = '\0';
  s_board.total = tuple_int(dict_find(it, MESSAGE_KEY_TOTAL));
  s_board.received = time(NULL);
  s_board.row_count = 0;

  if (rows) {
    const char *p = rows;
    const char *end = rows + strlen(rows);
    Slice rec;
    while (s_board.row_count < MAX_BOARD_ROWS &&
           next_slice(&p, end, RS, &rec)) {
      BoardRow *row = &s_board.rows[s_board.row_count];
      const char *fp = rec.s;
      const char *fend = rec.s + rec.len;
      Slice f;
      row->line[0] = row->direction[0] = '\0';
      row->mot = 0;
      row->time_count = 0;
      if (next_slice(&fp, fend, US, &f)) copy_slice(row->line, LINE_CAP, &f);
      if (next_slice(&fp, fend, US, &f)) copy_slice(row->direction, DIR_CAP, &f);
      if (next_slice(&fp, fend, US, &f)) row->mot = slice_int(&f);
      if (next_slice(&fp, fend, US, &f)) parse_times(row, &f);
      s_board.row_count++;
    }
  }
  if (s_handlers.on_board) s_handlers.on_board(&s_board);
}

static void handle_stops(DictionaryIterator *it) {
  const char *rows = tuple_str(dict_find(it, MESSAGE_KEY_ROWS));
  int total = tuple_int(dict_find(it, MESSAGE_KEY_TOTAL));
  int count = 0;
  if (rows) {
    const char *p = rows;
    const char *end = rows + strlen(rows);
    Slice rec;
    while (count < MAX_STOPS && next_slice(&p, end, RS, &rec)) {
      Stop *stop = &s_stops[count];
      const char *fp = rec.s;
      const char *fend = rec.s + rec.len;
      Slice f;
      stop->id[0] = stop->name[0] = '\0';
      stop->distance = -1;
      stop->fav = false;
      if (next_slice(&fp, fend, US, &f)) copy_slice(stop->id, STOP_ID_CAP, &f);
      if (next_slice(&fp, fend, US, &f))
        copy_slice(stop->name, STOP_NAME_CAP, &f);
      // distance is empty for fallback stops sent without a location
      if (next_slice(&fp, fend, US, &f) && f.len > 0) stop->distance = slice_int(&f);
      if (next_slice(&fp, fend, US, &f))
        stop->fav = f.len == 1 && f.s[0] == '1';
      count++;
    }
  }
  if (s_handlers.on_stops) s_handlers.on_stops(s_stops, count, total);
}

static void handle_trip(DictionaryIterator *it) {
  const char *rows = tuple_str(dict_find(it, MESSAGE_KEY_ROWS));
  int count = 0;
  if (rows) {
    const char *p = rows;
    const char *end = rows + strlen(rows);
    Slice rec;
    while (count < MAX_TRIP_STOPS && next_slice(&p, end, RS, &rec)) {
      TripStop *stop = &s_trip[count];
      const char *fp = rec.s;
      const char *fend = rec.s + rec.len;
      Slice f;
      stop->name[0] = '\0';
      stop->when = 0;
      stop->pos = POS_UPCOMING;
      stop->cancelled = false;
      if (next_slice(&fp, fend, US, &f))
        copy_slice(stop->name, TRIP_NAME_CAP, &f);
      if (next_slice(&fp, fend, US, &f)) stop->when = slice_int(&f);
      if (next_slice(&fp, fend, US, &f)) stop->pos = slice_int(&f);
      if (next_slice(&fp, fend, US, &f))
        stop->cancelled = (slice_int(&f) & FLAG_CANCELLED) != 0;
      count++;
    }
  }
  if (s_handlers.on_trip)
    s_handlers.on_trip(s_trip, count,
                       tuple_int(dict_find(it, MESSAGE_KEY_REMINDER)),
                       tuple_int(dict_find(it, MESSAGE_KEY_LAST_LEAD)));
}

static void handle_reminder(DictionaryIterator *it) {
  Tuple *error = dict_find(it, MESSAGE_KEY_ERROR);
  if (s_handlers.on_reminder)
    s_handlers.on_reminder(tuple_int(dict_find(it, MESSAGE_KEY_REMINDER)),
                           error ? error_text(tuple_int(error)) : NULL);
}

static void inbox_received(DictionaryIterator *it, void *ctx) {
  phone_ready();
  Tuple *type = dict_find(it, MESSAGE_KEY_MSG_TYPE);
  if (!type) return;  // the readiness answer carries no payload
  if (is_outdated(it)) return;
  switch (tuple_int(type)) {
    case MSG_BOARD:
      handle_board(it);
      break;
    case MSG_STOPS:
      handle_stops(it);
      break;
    case MSG_TRIP:
      handle_trip(it);
      break;
    case MSG_REMINDER:
      handle_reminder(it);
      break;
    case MSG_ERROR:
      // errors arrive as codes; the texts live watch-side, localized
      if (s_handlers.on_error)
        s_handlers.on_error(error_text(tuple_int(dict_find(it, MESSAGE_KEY_ERROR))));
      break;
  }
}

// --- public ----------------------------------------------------------------

void transport_init(const TransportHandlers *handlers) {
  s_handlers = *handlers;
  app_message_register_inbox_received(inbox_received);
  app_message_register_outbox_sent(outbox_sent);
  app_message_register_outbox_failed(outbox_failed);
  app_message_open(INBOX_SIZE, OUTBOX_SIZE);
  s_probe = app_timer_register(1, probe_timer, NULL);
}

void transport_deinit(void) {
  if (s_retry) app_timer_cancel(s_retry);
  s_retry = NULL;
  if (s_probe) app_timer_cancel(s_probe);
  s_probe = NULL;
}

void transport_request_departures(const char *stop_id) {
  enqueue(CMD_GET_DEPARTURES, MESSAGE_KEY_STOP_ID, stop_id);
}

void transport_request_nearby(void) { enqueue(CMD_GET_NEARBY, 0, NULL); }

void transport_request_init(void) { enqueue(CMD_INIT, 0, NULL); }

void transport_request_trip(const Selection *sel) {
  const BoardRow *row = &sel->row;
  snprintf(s_trip_ref, sizeof(s_trip_ref), "%s%c%s%c%ld", row->line, US,
           row->direction, US, (long)row->times[sel->slot].when);
  enqueue(CMD_GET_TRIP, MESSAGE_KEY_TRIP_REF, s_trip_ref);
}

void transport_request_reminder(int lead) {
  enqueue_lead(CMD_SET_REMINDER, MESSAGE_KEY_TRIP_REF, s_trip_ref, lead);
}

void transport_request_toggle_fav(const char *stop_id) {
  enqueue(CMD_TOGGLE_FAV, MESSAGE_KEY_STOP_ID, stop_id);
}

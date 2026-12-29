#include "trip.h"
#include <string.h>
#include "../chrome.h"
#include "../palette.h"
#include "../scroll.h"
#include "../strings.h"
#include "../tips.h"

// Perlschnur of the selected trip: the stop sequence as a timeline, colored
// in the line's Mot color up to where the vehicle currently is (the last stop
// whose departure time has passed — the API has no explicit vehicle
// position). The requested stop is the banded row.

#define PILL_MS 3000

// Minutes ahead a reminder can be set, 0 clears it.
static const uint8_t LEADS[] = {0, 1, 5, 10, 15, 20};
#define LEAD_COUNT ((int)ARRAY_LENGTH(LEADS))

static struct {
  Screen base;
  Selection ref;
  bool has_ref;
  TripStop stops[MAX_TRIP_STOPS];
  int count;
  bool loaded;
  const char *error;
  Scroll scroll;
  bool locked;
  // Names the departure after a switch: the view opens at the vehicle, so the
  // boarding stop and its countdown may be off screen.
  AppTimer *pill;
  char notice[32];  // takes the pill over from the departure when not empty
  bool notice_bell;
  int lead;      // minutes ahead a reminder is set, 0 for none
  int last_lead;
  bool waiting;  // for the phone to confirm a reminder
  int picking;   // index into LEADS, -1 when not picking
  void (*on_select)(const Selection *);
  void (*on_remind)(int lead);
} t;

// Rounded up: a stop 30 s out reads "1'"; once the time passes, the caller
// drops the ETA entirely — the colored string marks reached stops.
static void eta_text(char *dst, size_t cap, time_t when) {
  int secs = (int)(when - now_seconds());
  int mins = (secs + 59) / 60;
  if (mins > CLOCK_AFTER_MINUTES) {
    clock_text(dst, cap, when);
  } else {
    snprintf(dst, cap, "%d'", mins);
  }
}

// The string hugs the display's left edge: straight on rect screens, an arc
// parallel to the bezel on round ones.
static int16_t string_x(int16_t y) {
  return layout.inset + circle_inset(y, y) + 8;
}

// One bit per pixel has no gray to fall back on, so the stretch the vehicle
// hasn't reached is dashed instead of dimmed.
#ifdef PBL_COLOR
#define DASH_AHEAD false
#else
#define DASH_AHEAD true
#endif

static void fill_run(GContext *ctx, GColor color, int16_t x, int16_t y,
                     int16_t h, bool dashed) {
  if (h <= 0) return;
  if (!dashed) {
    fill(ctx, color, x, y, 2, h);
    return;
  }
  // phase off the absolute y so dashes line up across segment boundaries
  for (int16_t yy = y; yy < y + h; yy++) {
    if (((yy >> 1) & 1) == 0) fill(ctx, color, x, yy, 2, 1);
  }
}

// Poco had no line primitive and neither does the native context at this
// angle, so the curve is scanlines grouped into thin rectangles wherever x is
// constant.
static void draw_string(GContext *ctx, GColor color, int16_t y0, int16_t y1,
                        bool dashed) {
  int16_t ys = y0;
  int16_t x = string_x(y0);
  for (int16_t y = y0 + 1; y < y1; y++) {
    int16_t nx = string_x(y);
    if (nx == x) continue;
    fill_run(ctx, color, x - 1, ys, y - ys, dashed);
    ys = y;
    x = nx;
  }
  fill_run(ctx, color, x - 1, ys, y1 - ys, dashed);
}

// index of the last stop the vehicle already departed
static int last_passed(void) {
  time_t now = now_seconds();
  int passed = -1;
  for (int i = 0; i < t.count; i++) {
    if (t.stops[i].when <= now) passed = i;
  }
  return passed;
}

static int clamp_scroll(int s) {
  int max = t.count - list_rows();
  if (s > max) s = max;
  if (s < 0) s = 0;
  return s;
}

static void set_top_row(int row) {
  scroll_set(&t.scroll, row * layout.row_height);
}

static int mid_row(void) { return list_rows() / 2; }

// Whether the vehicle is on the middle row or above it.
static bool above_middle(void) {
  int y = last_passed() * layout.row_height - t.scroll.rest;
  return y <= mid_row() * layout.row_height;
}

// The view rides along with the vehicle, holding it on the middle row once it
// has drifted down that far. Above the middle nothing moves, so after the
// opening placement the vehicle wanders down the screen before the lock kicks
// in, and a manual scroll forward simply waits for the vehicle to catch up.
// Scrolling back drops the lock; re-arming it only once the
// vehicle sits at or above the middle again is what keeps the next tick from
// yanking the view forward while the user is looking at earlier stops.
static void keep_centered(void) {
  if (scroll_moving(&t.scroll)) return;
  if (above_middle()) t.locked = true;
  else if (t.locked) set_top_row(clamp_scroll(last_passed() - mid_row()));
}

static void hide_pill(void) {
  if (t.pill) app_timer_cancel(t.pill);
  t.pill = NULL;
}

static void pill_expired(void *ctx);

static void show_pill(const char *notice) {
  hide_pill();
  t.notice_bell = false;
  snprintf(t.notice, sizeof(t.notice), "%s", notice);
  t.pill = app_timer_register(PILL_MS, pill_expired, NULL);
  app_mark_dirty();
}

static void pill_expired(void *ctx) {
  t.pill = NULL;
  if (t.waiting) {
    t.waiting = false;
    show_pill(error_text(ERR_NETWORK));
  }
  app_mark_dirty();
}

// NULL until the trip is loaded
static const TripStop *boarding_stop(void) {
  for (int i = 0; i < t.count; i++) {
    if (t.stops[i].pos == POS_CURRENT) return &t.stops[i];
  }
  return NULL;
}

// The loaded trip refreshes, the times copied from the board do not.
static time_t boarding_time(void) {
  const TripStop *stop = boarding_stop();
  return stop ? stop->when : t.ref.row.times[t.ref.slot].when;
}

static bool in_time(int lead) {
  return boarding_time() - lead * 60 > now_seconds();
}

// Until the departure and not just until it reminds, like its line on the board.
static bool has_reminder(void) { return t.lead > 0 && in_time(0); }

static void lead_text(char *dst, size_t cap, int lead) {
  if (lead == 0) {
    snprintf(dst, cap, "%s", S->no_reminder);
  } else {
    snprintf(dst, cap, S->lead_format, lead);
  }
}

static bool offered(int i) {
  return LEADS[i] == 0 ? has_reminder() : in_time(LEADS[i]);
}

static void step_picker(int dir) {
  for (int n = 1; n < LEAD_COUNT; n++) {
    int i = (t.picking + n * dir + n * LEAD_COUNT) % LEAD_COUNT;
    if (!offered(i)) continue;
    t.picking = i;
    app_mark_dirty();
    return;
  }
}

static bool is_cancelled(void) {
  const TripStop *stop = boarding_stop();
  return t.ref.row.times[t.ref.slot].cancelled || (stop && stop->cancelled);
}

// Opens on the lead that is set or was last used here, or the longest one
// still possible below it.
static void open_picker(void) {
  // the reminder's state arrives with the trip
  if (!t.loaded) return;
  if (is_cancelled()) {
    show_pill(S->cancelled);
    return;
  }
  if (!in_time(LEADS[1]) && !has_reminder()) {
    show_pill(S->too_late);
    return;
  }
  int wanted = has_reminder() ? t.lead : t.last_lead;
  t.picking = in_time(LEADS[1]) ? 1 : 0;
  for (int i = 2; i < LEAD_COUNT; i++) {
    if (LEADS[i] <= wanted && in_time(LEADS[i])) t.picking = i;
  }
  t.waiting = false;
  tips_learned(TIP_REMINDER);
  hide_pill();
  app_mark_dirty();
}

static void pick_lead(void) {
  int lead = LEADS[t.picking];
  t.picking = -1;
  if (lead > 0 && !in_time(lead)) {
    show_pill(S->too_late);
    return;
  }
  t.waiting = true;
  show_pill("…");
  t.on_remind(lead);
}

void trip_set_reminder(int lead, const char *error) {
  t.waiting = false;
  if (!error) t.lead = lead;
  char text[sizeof(t.notice)];
  lead_text(text, sizeof(text), lead);
  show_pill(error ? error : text);
  t.notice_bell = !error && lead > 0;
}

// The group's next departure still worth following, wrapping around to the
// soonest; the current one when there is no other.
static int next_slot(void) {
  const BoardRow *row = &t.ref.row;
  for (int i = 1; i < row->time_count; i++) {
    int slot = (t.ref.slot + i) % row->time_count;
    const DepTime *dep = &row->times[slot];
    if (!dep->cancelled && dep->when > now_seconds()) return slot;
  }
  return t.ref.slot;
}

static void select_next(void) {
  int slot = next_slot();
  if (slot != t.ref.slot) {
    tips_learned(TIP_NEXT);
    Selection next = t.ref;
    next.slot = slot;
    t.on_select(&next);
  }
  show_pill("");
}

void trip_reset(const Selection *sel) {
  hide_pill();
  t.ref = *sel;
  t.has_ref = true;
  t.count = 0;
  t.lead = 0;
  t.waiting = false;
  t.picking = -1;
  t.loaded = false;
  t.error = NULL;
  set_top_row(0);
  t.locked = true;
}

void trip_set(const TripStop *stops, int count, int lead, int last_lead) {
  bool first = !t.loaded;
  if (count > MAX_TRIP_STOPS) count = MAX_TRIP_STOPS;
  memcpy(t.stops, stops, sizeof(TripStop) * count);
  t.count = count;
  t.lead = lead;
  t.last_lead = last_lead;
  t.loaded = true;
  t.error = NULL;
  // open with the vehicle no lower than the second row, so the first glance
  // shows mostly what's still ahead; the middle-row lock takes over once the
  // vehicle has wandered down that far
  if (first) set_top_row(clamp_scroll(last_passed() - 1));
  keep_centered();
  app_mark_dirty();
}

const Selection *trip_ref(void) { return t.has_ref ? &t.ref : NULL; }

bool trip_finished(void) { return t.loaded && last_passed() >= t.count - 1; }

static void set_error(Screen *scr, const char *reason) {
  if (!t.loaded) t.error = reason;
  app_mark_dirty();
}

static void on_button(Screen *scr, ButtonAction which) {
  if (t.picking >= 0) {
    if (which == BTN_UP) step_picker(1);
    else if (which == BTN_DOWN) step_picker(-1);
    else pick_lead();
    return;
  }
  if (which == BTN_SELECT) {
    select_next();
    return;
  }
  if (which == BTN_SELECT_LONG) {
    open_picker();
    return;
  }
  if (!t.loaded) return;
  int prev = t.scroll.px;
  int row = t.scroll.px / layout.row_height;
  set_top_row(clamp_scroll(row + (which == BTN_DOWN ? 1 : -1)));
  // a hold parked against either end has nothing to redraw, and the lock
  // below can only come out the way it went in while the view sits still
  if (t.scroll.px == prev) return;
  // Re-derive the lock right here rather than clearing it and waiting for the
  // next tick: a stop passing inside that window would push the vehicle below
  // the middle with the lock still down, losing it for good.
  t.locked = above_middle();
  app_mark_dirty();
}

// Back closes the picker instead of popping the screen.
static bool on_back(Screen *scr) {
  if (t.picking < 0) return false;
  t.picking = -1;
  app_mark_dirty();
  return true;
}

static void tick(Screen *scr) {
  // the vehicle advances with the clock, not just with a refresh
  if (t.loaded) keep_centered();
  app_mark_dirty();
}

// Only what would work, and not over a notice or the picker.
static int tips(Screen *scr) {
  if (!t.loaded || t.pill || t.picking >= 0) return 0;
  int offered = 0;
  if (next_slot() != t.ref.slot) offered |= TIP_BIT(TIP_NEXT);
  if (t.lead == 0 && in_time(LEADS[1]) && !is_cancelled())
    offered |= TIP_BIT(TIP_REMINDER);
  return offered;
}

#ifdef PBL_TOUCH
static int max_scroll(void) {
  return clamp_scroll(t.count) * layout.row_height;
}

static bool catch_scroll(Screen *scr) { return scroll_catch(&t.scroll); }

static void scroll_by(Screen *scr, int delta) {
  scroll_drag(&t.scroll, delta, max_scroll());
}

static void release_scroll(Screen *scr, int velocity) {
  int prev = t.scroll.rest;
  scroll_settle(&t.scroll, velocity, layout.row_height, max_scroll());
  // like Up and Down, only a move to another row decides about the lock
  if (t.scroll.rest != prev) t.locked = above_middle();
}

// a drag steps through the picker, and scrolls the stops otherwise
static int scroll_step(Screen *scr) {
  return t.picking >= 0 ? layout.row_height : 0;
}

static void drag_by(Screen *scr, int dir) {
  on_button(scr, dir > 0 ? BTN_DOWN : BTN_UP);
}

// the stops are nothing to pick from, so a tap anywhere acts like Select
static void on_tap(Screen *scr, int16_t y) { on_button(scr, BTN_SELECT); }

static void on_long_press(Screen *scr, int16_t y) {
  // the picker takes a hold to open, and a tap to settle
  if (t.picking < 0) on_button(scr, BTN_SELECT_LONG);
}
#endif

static void draw_departure_pill(GContext *ctx) {
  char text[24];
  char eta[12];
  time_t when = boarding_time();
  int nth = t.ref.slot + 1;
  int count = t.ref.row.time_count;
  if (when > now_seconds()) {
    eta_text(eta, sizeof(eta), when);
    snprintf(text, sizeof(text), "%s · %d/%d", eta, nth, count);
  } else {
    snprintf(text, sizeof(text), "%d/%d", nth, count);
  }
  draw_pill(ctx, text, false);
}

static void draw(Screen *scr, GContext *ctx) {
  char clock[8];
  now_text(clock, sizeof(clock));
  GColor mot = t.has_ref ? palette_mot(t.ref.row.mot) : paint.fg;

  fill(ctx, paint.bg, 0, 0, layout.width, layout.height);
  char title[LINE_CAP + DIR_CAP + 4];
  if (t.has_ref) {
    snprintf(title, sizeof(title), "%s  %s", t.ref.row.line,
             t.ref.row.direction);
  } else {
    strncpy(title, S->trip, sizeof(title) - 1);
    title[sizeof(title) - 1] = '\0';
  }

  int16_t top = layout.header_height + 2;
  if (t.error) {
    draw_centered(ctx, t.error, paint.small, paint.muted, top + 20);
  } else if (!t.loaded) {
    draw_centered(ctx, S->loading, paint.regular, paint.muted, top + 20);
  } else {
    time_t now = now_seconds();
    int passed = last_passed();
    int16_t rh = layout.row_height;
    int16_t bottom = list_bottom(rh, list_rows());
    int16_t y = top - t.scroll.px % rh;

    for (int i = t.scroll.px / rh; i < t.count && y < bottom; i++) {
      int16_t inset = list_row_inset(y, rh, list_rows());
      const TripStop *stop = &t.stops[i];
      // the boarding stop gets a band in the line's color — a white inversion
      // would read as a cursor, which this list has none of
      bool own = stop->pos == POS_CURRENT;
      GColor row_bg = own ? mot : paint.bg;
      if (own) fill(ctx, row_bg, 0, y, layout.width, rh);
      // the line's color turns white on the own row's colored band
      GColor mot_on = own ? paint.badge_text : mot;
      int16_t cy = y + rh / 2;
      int16_t dot_x = string_x(cy);

      bool prev_own = i > 0 && t.stops[i - 1].pos == POS_CURRENT;
      bool next_own = i + 1 < t.count && t.stops[i + 1].pos == POS_CURRENT;
      int16_t yb = y + rh;

      // timeline: two half-segments per row, colored where the vehicle has
      // already been. Only the run's true first and last stop terminate the
      // string — a scrolled-off neighbor still gets its connecting stub. The
      // stubs reach 4 px into the neighboring rows, so each piece picks the
      // white variant by the band it lands on, not by the row that draws it.
      if (i > 0) {
        bool a_passed = i <= passed;
        GColor c = a_passed ? (prev_own ? paint.badge_text : mot) : paint.muted;
        draw_string(ctx, c, y - 4, y, !a_passed && DASH_AHEAD);
        c = a_passed ? (own ? paint.badge_text : mot) : paint.muted;
        draw_string(ctx, c, y, cy, !a_passed && DASH_AHEAD);
      }
      if (i < t.count - 1) {
        bool b_passed = i + 1 <= passed;
        GColor c = b_passed ? (own ? paint.badge_text : mot) : paint.muted;
        draw_string(ctx, c, cy, yb, !b_passed && DASH_AHEAD);
        c = b_passed ? (next_own ? paint.badge_text : mot) : paint.muted;
        draw_string(ctx, c, yb, cy + rh / 2 + 4, !b_passed && DASH_AHEAD);
      }

      if (i <= passed) {
        // filled up to the vehicle, which gets the biggest dot
        int16_t d = i == passed ? 6 : 4;
        fill(ctx, mot_on, dot_x - d, cy - d, d * 2, d * 2);
      } else {
        // hollow ring for stops still ahead
        fill(ctx, own ? paint.badge_text : paint.muted, dot_x - 4, cy - 4, 8,
             8);
        fill(ctx, row_bg, dot_x - 2, cy - 2, 4, 4);
      }

      // stops the vehicle already reached show no time — the colored string
      // and the filled dots mark them
      char eta[12] = "";
      if (stop->cancelled) {
        strncpy(eta, "X", sizeof(eta) - 1);
      } else if (stop->when > now) {
        eta_text(eta, sizeof(eta), stop->when);
      }
      int16_t eta_x = layout.width - inset;
      if (eta[0]) {
        GFont eta_font = own ? paint.bold : paint.small;
        int eta_w = text_width(eta, eta_font);
        eta_x -= eta_w;
        draw_text_at(ctx, eta, eta_font,
                     own                ? paint.badge_text
                     : stop->cancelled  ? paint.cancelled
                                        : paint.muted,
                     eta_x, y + (own ? 4 : 6));
      }

      GColor name_color = own               ? paint.badge_text
                          : stop->cancelled ? paint.cancelled
                          : i < passed      ? paint.muted
                                            : paint.fg;
      GFont name_font = own ? paint.bold : paint.regular;
      // the dot sits at the row-center inset; the name spans the whole row
      // height, so on steep arc rows it needs the row's full inset
      int16_t name_x = dot_x + 12;
      if (name_x < inset + 8) name_x = inset + 8;
      char name[TRIP_NAME_CAP + 8];
      fit_text(name, sizeof(name), stop->name, name_font,
               eta_x - 8 - name_x);
      draw_text_at(ctx, name, name_font, name_color, name_x, y + 2);
      y += rh;
    }
    trim_list(ctx, rh, list_rows());
    // the string runs on a little when more stops follow
    int below = t.scroll.px / rh + list_rows();
    if (below < t.count) {
      bool reached = below <= passed;
      bool own = t.stops[below].pos == POS_CURRENT;
      GColor c = !reached ? paint.muted : own ? paint.badge_text : mot;
      draw_string(ctx, c, bottom, bottom + 3, !reached && DASH_AHEAD);
    }
  }
  draw_header(ctx, title, clock, mot, paint.badge_text, has_reminder());
  if (layout.round) {
    // clock in the bottom arc, where rows no longer fit
    draw_centered(ctx, clock, paint.small, paint.muted, layout.height - 18);
  }
  if (t.picking >= 0) {
    char text[sizeof(t.notice)];
    lead_text(text, sizeof(text), LEADS[t.picking]);
    draw_pill(ctx, text, LEADS[t.picking] > 0);
  } else if (t.pill && t.notice[0]) {
    draw_pill(ctx, t.notice, t.notice_bell);
  } else if (t.pill) {
    draw_departure_pill(ctx);
  }
}

Screen *trip_screen(void) {
  t.base.draw = draw;
  t.base.on_button = on_button;
  t.base.on_back = on_back;
  t.base.tick = tick;
  t.base.set_error = set_error;
  t.base.tips = tips;
#ifdef PBL_TOUCH
  t.base.scroll_step = scroll_step;
  t.base.drag_by = drag_by;
  t.base.catch_scroll = catch_scroll;
  t.base.scroll_by = scroll_by;
  t.base.release_scroll = release_scroll;
  t.base.on_tap = on_tap;
  t.base.on_long_press = on_long_press;
#endif
  t.picking = -1;
  return &t.base;
}

void trip_set_callbacks(void (*on_select)(const Selection *),
                        void (*on_remind)(int lead)) {
  t.on_select = on_select;
  t.on_remind = on_remind;
}

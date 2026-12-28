#include "trip.h"
#include <string.h>
#include "../chrome.h"
#include "../palette.h"
#include "../strings.h"

// Perlschnur of the selected trip: the stop sequence as a timeline, colored
// in the line's Mot color up to where the vehicle currently is (the last stop
// whose departure time has passed — the API has no explicit vehicle
// position). The requested stop is the banded row.

#define PILL_MS 3000

static struct {
  Screen base;
  Selection ref;
  bool has_ref;
  TripStop stops[MAX_TRIP_STOPS];
  int count;
  bool loaded;
  const char *error;
  int scroll;
  bool locked;
  // Names the departure after a switch: the view opens at the vehicle, so the
  // boarding stop and its countdown may be off screen.
  AppTimer *pill;
  void (*on_select)(const Selection *);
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

static int mid_row(void) { return list_rows() / 2; }

// The view rides along with the vehicle, holding it on the middle row once it
// has drifted down that far. Above the middle nothing moves, so after the
// opening placement the vehicle wanders down the screen before the lock kicks
// in, and a manual scroll forward simply waits for the vehicle to catch up.
// Scrolling back drops the lock (on_button); re-arming it only once the
// vehicle sits at or above the middle again is what keeps the next tick from
// yanking the view forward while the user is looking at earlier stops.
static void keep_centered(void) {
  int mid = mid_row();
  int passed = last_passed();
  int row = passed - t.scroll;
  if (row <= mid) t.locked = true;
  if (t.locked && row > mid) t.scroll = clamp_scroll(passed - mid);
}

static void pill_expired(void *ctx) {
  t.pill = NULL;
  app_mark_dirty();
}

static void hide_pill(void) {
  if (t.pill) app_timer_cancel(t.pill);
  t.pill = NULL;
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
    Selection next = t.ref;
    next.slot = slot;
    t.on_select(&next);
  }
  hide_pill();
  t.pill = app_timer_register(PILL_MS, pill_expired, NULL);
  app_mark_dirty();
}

void trip_reset(const Selection *sel) {
  hide_pill();
  t.ref = *sel;
  t.has_ref = true;
  t.count = 0;
  t.loaded = false;
  t.error = NULL;
  t.scroll = 0;
  t.locked = true;
}

void trip_set(const TripStop *stops, int count) {
  bool first = !t.loaded;
  if (count > MAX_TRIP_STOPS) count = MAX_TRIP_STOPS;
  memcpy(t.stops, stops, sizeof(TripStop) * count);
  t.count = count;
  t.loaded = true;
  t.error = NULL;
  // open with the vehicle no lower than the second row, so the first glance
  // shows mostly what's still ahead; the middle-row lock takes over once the
  // vehicle has wandered down that far
  if (first) t.scroll = clamp_scroll(last_passed() - 1);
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
  if (which == BTN_SELECT) {
    select_next();
    return;
  }
  if (!t.loaded) return;
  int prev = t.scroll;
  if (which == BTN_DOWN) t.scroll = clamp_scroll(t.scroll + 1);
  else if (which == BTN_UP) t.scroll = clamp_scroll(t.scroll - 1);
  else return;
  // a hold parked against either end has nothing to redraw, and the lock
  // below can only come out the way it went in while the view sits still
  if (t.scroll == prev) return;
  // Re-derive the lock right here rather than clearing it and waiting for the
  // next tick: a stop passing inside that window would push the vehicle below
  // the middle with the lock still down, losing it for good.
  t.locked = last_passed() - t.scroll <= mid_row();
  app_mark_dirty();
}

static void tick(Screen *scr) {
  // the vehicle advances with the clock, not just with a refresh
  if (t.loaded) keep_centered();
  app_mark_dirty();
}

#ifdef PBL_TOUCH
static int scroll_step(Screen *scr) { return layout.row_height; }

// no cursor here to step aside, so a drag is exactly what Up and Down do,
// including how they release the follow-the-vehicle lock
static void drag_by(Screen *scr, int dir) {
  on_button(scr, dir > 0 ? BTN_DOWN : BTN_UP);
}

// the stops are nothing to pick from, so a tap anywhere acts like Select
static void on_tap(Screen *scr, int16_t y) { on_button(scr, BTN_SELECT); }
#endif

// The loaded trip refreshes, the times copied from the board do not.
static time_t boarding_time(void) {
  for (int i = 0; i < t.count; i++) {
    if (t.stops[i].pos == POS_CURRENT) return t.stops[i].when;
  }
  return t.ref.row.times[t.ref.slot].when;
}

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
  draw_pill(ctx, text);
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
  draw_header(ctx, title, clock, mot, paint.badge_text);

  int16_t top = layout.header_height + 2;
  if (t.error) {
    draw_centered(ctx, t.error, paint.small, paint.muted, top + 20);
  } else if (!t.loaded) {
    draw_centered(ctx, S->loading, paint.regular, paint.muted, top + 20);
  } else {
    time_t now = now_seconds();
    int passed = last_passed();
    int16_t rh = layout.row_height;
    int16_t y = top;

    for (int i = t.scroll; i < t.count; i++) {
      int16_t inset = row_inset(y, rh);
      if (inset < 0) break;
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
        // stay off the header on the first visible row
        if (i != t.scroll)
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
  }
  if (layout.round) {
    // clock in the bottom arc, where rows no longer fit
    draw_centered(ctx, clock, paint.small, paint.muted, layout.height - 18);
  }
  if (t.pill) draw_departure_pill(ctx);
}

Screen *trip_screen(void) {
  t.base.draw = draw;
  t.base.on_button = on_button;
  t.base.on_back = NULL;
  t.base.tick = tick;
  t.base.set_error = set_error;
#ifdef PBL_TOUCH
  t.base.scroll_step = scroll_step;
  t.base.drag_by = drag_by;
  t.base.on_tap = on_tap;
#endif
  return &t.base;
}

void trip_set_callback(void (*on_select)(const Selection *)) {
  t.on_select = on_select;
}

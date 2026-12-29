#include "touch.h"

#ifdef PBL_TOUCH

#include <pebble.h>
#include "chrome.h"
#include "dvb.h"
#include "tips.h"

// Touch mirrors the buttons rather than replacing them: a drag scrolls the
// list, a tap picks what it lands on or, with nothing to pick, acts as Select,
// a hold does what holding Select does, and a sweep left to right goes back.
// The watch delivers nothing but touchdown, position updates and liftoff —
// there is no system recogniser — so the gestures are derived here and fed to
// the same screen methods the buttons drive. Liftoff's coordinates are not to
// be trusted, so the last position seen while down is what a tap or a sweep is
// judged on.
//
// A finger never lands as still as a button press: travel within SLOP stays a
// tap, and the first move past it settles whether this touch is a scroll or a
// sweep. That axis then holds for the rest of the touch, so a sloppy drag down
// the list can't trip the back sweep half way.
#define SLOP 8
// Matches the Select hold in app.c; holding is holding, whatever the input.
#define HOLD_MS 500
// The light comes on with the first touch whatever "Wake on touch" is set to,
// and the watch may report it before or after that touch. Long enough to also
// swallow the second half of a double tap meant to wake the watch.
#define WAKE_MS 500
// A finger that rested this long before lifting was not flicking.
#define REST_MS 100
// Updates queue up while the app draws and then arrive at once, so the speed is
// only taken over at least this long.
#define TRACK_MS 20

typedef enum { AXIS_NONE, AXIS_SCROLL, AXIS_SWIPE } Axis;

static bool s_down;
static int16_t s_down_x, s_down_y;
static int16_t s_last_x, s_last_y;
static Axis s_axis;
// vertical travel not yet spent on a scroll step
static int s_unspent;
// speed of the drag in px/s, positive towards later rows
static int s_velocity;
static uint32_t s_moved_at;
// travel since then, not yet part of the speed
static int s_travel;
static AppTimer *s_hold;
// a hold or waking the light already claimed this touch, so nothing else may act
static bool s_claimed;
// pending while the light has only just come on
static AppTimer *s_wake;
// Back wants a deliberate sweep across a good part of the screen.
static int16_t s_swipe_min_dx;

static uint32_t now_ms(void) {
  time_t s;
  uint16_t ms;
  time_ms(&s, &ms);
  return (uint32_t)s * 1000 + ms;
}

static void track(int delta) {
  uint32_t now = now_ms();
  int elapsed = now - s_moved_at;
  s_travel += delta;
  if (elapsed < TRACK_MS) return;
  int v = s_travel * 1000 / elapsed;
  // smoothed, single updates jitter
  s_velocity = s_velocity ? (s_velocity + v) / 2 : v;
  s_travel = 0;
  s_moved_at = now;
}

// Whether the finger landed on the tip, where it must not pick what is hidden.
static bool dismiss_tip(void) {
  bool on_tip = tips_cover(s_down_x, s_down_y);
  tips_dismiss();
  return on_tip;
}

static void hold_fired(void *ctx) {
  s_hold = NULL;
  s_claimed = true;
  if (dismiss_tip()) return;
  Screen *t = app_top_screen();
  // where the finger landed, not where it has drifted to: a hold that wandered
  // within SLOP must still resolve to the row the user put their finger on
  if (t && t->on_long_press) t->on_long_press(t, s_down_y);
}

static void cancel_hold(void) {
  if (s_hold) app_timer_cancel(s_hold);
  s_hold = NULL;
}

static void wake_expired(void *ctx) { s_wake = NULL; }

static void cancel_wake(void) {
  if (s_wake) app_timer_cancel(s_wake);
  s_wake = NULL;
}

static void backlight_handler(bool on) {
  if (!on) return;
  cancel_wake();
  s_wake = app_timer_register(WAKE_MS, wake_expired, NULL);
  if (s_down) {
    s_claimed = true;
    cancel_hold();
  }
}

static void touch_begin(int16_t x, int16_t y) {
  s_down = true;
  s_down_x = s_last_x = x;
  s_down_y = s_last_y = y;
  s_axis = AXIS_NONE;
  s_unspent = 0;
  s_claimed = s_wake != NULL;
  cancel_hold();
  if (s_claimed) return;
  s_velocity = 0;
  s_travel = 0;
  s_moved_at = now_ms();
  Screen *t = app_top_screen();
  // touching a gliding list stops it and must not pick a row as well
  if (t && t->catch_scroll && t->catch_scroll(t)) {
    s_axis = AXIS_SCROLL;
    return;
  }
  s_hold = app_timer_register(HOLD_MS, hold_fired, NULL);
}

static void touch_move(int16_t x, int16_t y) {
  if (!s_down || s_claimed) return;
  Screen *t = app_top_screen();
  int step = (t && t->scroll_step) ? t->scroll_step(t) : 0;
  if (s_axis == AXIS_NONE) {
    int dx = abs(x - s_down_x);
    int dy = abs(y - s_down_y);
    if (dx < SLOP && dy < SLOP) return;
    s_axis = dy >= dx ? AXIS_SCROLL : AXIS_SWIPE;
    // a moving finger is no longer holding still
    cancel_hold();
    // the slop itself is not scroll travel, so the list starts moving from
    // where the drag was recognised instead of jumping a row at once
    s_moved_at = now_ms();
  } else if (s_axis == AXIS_SCROLL && !step && t && t->scroll_by) {
    int delta = s_last_y - y;
    track(delta);
    t->scroll_by(t, delta);
  } else if (s_axis == AXIS_SCROLL) {
    s_unspent += y - s_last_y;
    while (step && s_unspent <= -step) {
      s_unspent += step;
      // dragging up pulls later rows into view, the way Down does
      if (t->drag_by) t->drag_by(t, 1);
    }
    while (step && s_unspent >= step) {
      s_unspent -= step;
      if (t->drag_by) t->drag_by(t, -1);
    }
  }
  s_last_x = x;
  s_last_y = y;
}

static void touch_end(void) {
  if (!s_down) return;
  s_down = false;
  cancel_hold();
  Screen *t = app_top_screen();
  // even a claimed touch must not leave the list between two rows
  if (s_axis == AXIS_SCROLL && t && t->release_scroll) {
    bool rested = s_claimed || now_ms() - s_moved_at > REST_MS;
    t->release_scroll(t, rested ? 0 : s_velocity);
  }
  if (s_claimed) return;
  bool on_tip = dismiss_tip();
  if (s_axis == AXIS_SWIPE) {
    int dx = s_last_x - s_down_x;
    int dy = abs(s_last_y - s_down_y);
    // left to right only, and unambiguously sideways
    if (dx >= s_swipe_min_dx && dx > 2 * dy) app_back();
  } else if (s_axis == AXIS_NONE && !on_tip) {
    // a scroll has already done its work on the way
    if (t && t->on_tap) t->on_tap(t, s_last_y);
  }
}

static void touch_handler(const TouchEvent *event, void *context) {
  switch (event->type) {
    case TouchEvent_Touchdown:
      touch_begin(event->x, event->y);
      break;
    case TouchEvent_PositionUpdate:
      touch_move(event->x, event->y);
      break;
    case TouchEvent_Liftoff:
      touch_end();
      break;
  }
}

void touch_init(void) {
  s_swipe_min_dx = (layout.width * 35 + 50) / 100;
  backlight_service_subscribe(backlight_handler);
  touch_service_subscribe(touch_handler, NULL);
}

void touch_deinit(void) {
  cancel_hold();
  cancel_wake();
  touch_service_unsubscribe();
  backlight_service_unsubscribe();
}

#endif  // PBL_TOUCH

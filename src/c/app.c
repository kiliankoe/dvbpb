#include <pebble.h>
#include "chrome.h"
#include "designs/design.h"
#include "dvb.h"
#include "palette.h"
#include "screens/departures.h"
#include "screens/stops.h"
#include "screens/trip.h"
#include "strings.h"
#include "tips.h"
#include "touch.h"
#include "transport.h"

#define TICK_MS 5000
#define REFRESH_MS 30000
// the trip view is for watching a vehicle close in, so it refreshes faster
#define TRIP_REFRESH_MS 15000

// What counts as holding a button rather than pressing it, for Select's long
// press and for the Up/Down repeat alike. Select fires on release so holding
// it can mean something else (the departures screen opens its design picker).
#define HOLD_MS 500
// Once a hold passes that bar, Up/Down keep the list moving at a steady rate.
// No ramp-up, so the scroll reads as one continuous glide.
#define REPEAT_MS 150
// A board older than this is worth topping up the moment it comes back into
// view.
#define STALE_SECONDS 10

static Window *s_window;
static Layer *s_layer;

static Screen *s_departures;
static Screen *s_stops;
static Screen *s_trip;

// tiny screen stack: top screen is visible and gets the buttons
#define MAX_STACK 4
static Screen *s_stack[MAX_STACK];
static int s_depth;

// A reminder set or cleared on the trip screen moves its line on the board.
static bool s_board_outdated;

void app_mark_dirty(void) {
  if (s_layer) layer_mark_dirty(s_layer);
}

static Screen *top(void) { return s_depth > 0 ? s_stack[s_depth - 1] : NULL; }

Screen *app_top_screen(void) { return top(); }

static bool stack_contains(const Screen *s) {
  for (int i = 0; i < s_depth; i++) {
    if (s_stack[i] == s) return true;
  }
  return false;
}

static void set_stack(Screen *a, Screen *b) {
  s_depth = 0;
  if (a) s_stack[s_depth++] = a;
  if (b) s_stack[s_depth++] = b;
  tips_new_visit();
  app_mark_dirty();
}

static void push(Screen *s) {
  if (s_depth >= MAX_STACK) return;
  s_stack[s_depth++] = s;
  tips_new_visit();
  app_mark_dirty();
}

static void pop(void) {
  if (s_depth <= 1) {
    window_stack_pop_all(false);
    return;
  }
  s_depth--;
  tips_new_visit();
  Screen *t = top();
  app_mark_dirty();
  // smart entry seats the stops screen under the board without data; fetch it
  // the first time the user actually backs into it
  if (t == s_stops && !stops_has_data()) transport_request_nearby();
  // a stay on the trip screen leaves the board stale; top it up right away
  if (t == s_departures && departures_has_board() &&
      (s_board_outdated || departures_age() > STALE_SECONDS)) {
    s_board_outdated = false;
    transport_request_departures(departures_stop_id());
  }
}

// --- transport handlers ----------------------------------------------------

static void on_board(const Board *board) {
  departures_set_board(board);
  // smart entry answered with a board directly (the boot splash is the bare
  // departures screen); seat the stops list underneath so Back leads there
  // instead of exiting
  if (!stack_contains(s_stops)) set_stack(s_stops, s_departures);
}

static void on_stops(const Stop *list, int count, int total) {
  stops_set(list, count, total);
  if (!stack_contains(s_stops)) set_stack(s_stops, NULL);
}

static void on_trip(const TripStop *list, int count, int lead, int last_lead) {
  trip_set(list, count, lead, last_lead);
}

static void on_reminder(int lead, const char *error) {
  trip_set_reminder(lead, error);
  if (error) return;
  if (top() == s_departures && departures_has_board()) {
    transport_request_departures(departures_stop_id());
  } else {
    s_board_outdated = true;
  }
}

static void on_error(const char *reason) {
  Screen *t = top();
  if (t && t->set_error) t->set_error(t, reason);
}

// --- screen callbacks ------------------------------------------------------

static void select_stop(const Stop *stop) {
  departures_reset(stop->name);
  transport_request_departures(stop->id);
  push(s_departures);
}

static void toggle_fav(const Stop *stop) {
  transport_request_toggle_fav(stop->id);
}

static void follow_departure(const Selection *sel) {
  trip_reset(sel);
  transport_request_trip(sel);
}

static void select_departure(const Selection *sel) {
  follow_departure(sel);
  push(s_trip);
}

// --- buttons ---------------------------------------------------------------

static bool s_booted;
static bool s_select_down;
static AppTimer *s_select_hold;

static ButtonId s_repeat_key = NUM_BUTTONS;
static ButtonAction s_repeat_action;
static Screen *s_repeat_screen;
static AppTimer *s_repeat_timer;

static void deliver(Screen *s, ButtonAction which) {
  if (s && s->on_button) s->on_button(s, which);
}

static void boot_done(void *ctx) { s_booted = true; }

static void select_hold_fired(void *ctx) {
  s_select_hold = NULL;
  deliver(top(), BTN_SELECT_LONG);
}

static void select_pressed(ClickRecognizerRef r, void *ctx) {
  // a held key can auto-repeat press events (e.g. the emulator keyboard);
  // re-arming the hold timer on each would fire select-long repeatedly and
  // leave a stray timer pending at release, turning every long press into a
  // select as well
  if (s_select_down) return;
  s_select_down = true;
  tips_dismiss();
  // the Select that launched the app can still be down when we start; don't
  // let it grow into a long press
  if (!s_booted) return;
  s_select_hold = app_timer_register(HOLD_MS, select_hold_fired, NULL);
}

static void select_released(ClickRecognizerRef r, void *ctx) {
  s_select_down = false;
  if (s_select_hold) {
    app_timer_cancel(s_select_hold);
    s_select_hold = NULL;
    deliver(top(), BTN_SELECT);
  }
}

static void stop_repeat(void) {
  if (s_repeat_timer) app_timer_cancel(s_repeat_timer);
  s_repeat_timer = NULL;
  s_repeat_key = NUM_BUTTONS;
  s_repeat_screen = NULL;
}

static void repeat_tick(void *ctx) {
  s_repeat_timer = app_timer_register(REPEAT_MS, repeat_tick, NULL);
  // bound to the screen the hold started on: a Back or Select part way
  // through a hold must not scroll whatever comes up next
  if (top() == s_repeat_screen) deliver(s_repeat_screen, s_repeat_action);
}

static void updown_pressed(ClickRecognizerRef r, void *ctx) {
  ButtonId b = click_recognizer_get_button_id(r);
  // a held key can auto-repeat push events (e.g. the emulator keyboard); the
  // repeat timer already carries the hold
  if (s_repeat_key == b) return;
  tips_dismiss();
  // the other direction losing its hold to this one is fine, a watch has one
  // finger per button anyway
  stop_repeat();

  ButtonAction action = (b == BUTTON_ID_UP) ? BTN_UP : BTN_DOWN;
  Screen *t = top();
  deliver(t, action);

  s_repeat_key = b;
  s_repeat_action = action;
  s_repeat_screen = t;
  // an ordinary press outlasts a few frames, so the repeat waits out the hold
  // bar first — otherwise a single tap would run off by a few rows
  s_repeat_timer = app_timer_register(HOLD_MS, repeat_tick, NULL);
}

static void updown_released(ClickRecognizerRef r, void *ctx) {
  if (s_repeat_key == click_recognizer_get_button_id(r)) stop_repeat();
}

void app_back(void) {
  // a screen may consume Back (e.g. to cancel its picker)
  Screen *t = top();
  if (t && t->on_back && t->on_back(t)) return;
  pop();
}

static void back_pressed(ClickRecognizerRef r, void *ctx) {
  tips_dismiss();
  app_back();
}

static void click_config(void *ctx) {
  window_raw_click_subscribe(BUTTON_ID_UP, updown_pressed, updown_released,
                             NULL);
  window_raw_click_subscribe(BUTTON_ID_DOWN, updown_pressed, updown_released,
                             NULL);
  window_raw_click_subscribe(BUTTON_ID_SELECT, select_pressed, select_released,
                             NULL);
  // Back only yields its default "leave the app" behaviour to a single-click
  // subscription; a raw one is ignored and the app would exit under us.
  window_single_click_subscribe(BUTTON_ID_BACK, back_pressed);
}

// --- timers ----------------------------------------------------------------

static void tick_timer(void *ctx) {
  app_timer_register(TICK_MS, tick_timer, NULL);
  Screen *t = top();
  if (t && t->tick) t->tick(t);
}

static void refresh_timer(void *ctx) {
  app_timer_register(REFRESH_MS, refresh_timer, NULL);
  if (top() == s_departures && departures_has_board()) {
    transport_request_departures(departures_stop_id());
  }
}

static void trip_refresh_timer(void *ctx) {
  app_timer_register(TRIP_REFRESH_MS, trip_refresh_timer, NULL);
  const Selection *ref = trip_ref();
  if (top() == s_trip && ref && !trip_finished()) {
    transport_request_trip(ref);
  }
}

// --- boot ------------------------------------------------------------------

static void update_proc(Layer *layer, GContext *ctx) {
  Screen *t = top();
  if (t && t->draw) t->draw(t, ctx);
  if (t && t->tips) tips_draw(ctx, t->tips(t));
}

int main(void) {
  s_window = window_create();
  window_set_background_color(s_window, GColorBlack);
  window_set_click_config_provider(s_window, click_config);
  window_stack_push(s_window, false);

  Layer *root = window_get_root_layer(s_window);
  GRect bounds = layer_get_bounds(root);
  chrome_init(bounds);
  palette_init();
  strings_init();
  tips_init();

  s_layer = layer_create(bounds);
  layer_set_update_proc(s_layer, update_proc);
  layer_add_child(root, s_layer);

  s_departures = departures_screen();
  s_stops = stops_screen();
  s_trip = trip_screen();
  departures_set_callback(select_departure);
  stops_set_callbacks(select_stop, toggle_fav);
  trip_set_callbacks(follow_departure, transport_request_reminder);

  static const TransportHandlers handlers = {
      .on_board = on_board,
      .on_stops = on_stops,
      .on_trip = on_trip,
      .on_reminder = on_reminder,
      .on_error = on_error,
  };
  transport_init(&handlers);
  touch_init();

  // boot: the departures screen doubles as splash while pkjs decides
  set_stack(s_departures, NULL);
  transport_request_init();

  app_timer_register(1000, boot_done, NULL);
  app_timer_register(TICK_MS, tick_timer, NULL);
  app_timer_register(REFRESH_MS, refresh_timer, NULL);
  app_timer_register(TRIP_REFRESH_MS, trip_refresh_timer, NULL);

  app_event_loop();
  // holding Back leaves the app without a click
  tips_dismiss();

  touch_deinit();
  transport_deinit();
  layer_destroy(s_layer);
  window_destroy(s_window);
}

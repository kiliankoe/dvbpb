#include "scroll.h"
#include "dvb.h"

static int clamp(int v, int min, int max) {
  return v < min ? min : v > max ? max : v;
}

#ifdef PBL_TOUCH
static void stop(Scroll *s) {
  Animation *a = s->settling;
  // cleared here, an animation yet to draw its first frame never reports back
  s->settling = NULL;
  if (a) animation_unschedule(a);
}
#endif

void scroll_set(Scroll *s, int px) {
#ifdef PBL_TOUCH
  stop(s);
  s->held = false;
#endif
  s->px = s->rest = px;
}

void scroll_shift(Scroll *s, int by, int max) {
  s->px = clamp(s->px + by, 0, max);
  s->rest = clamp(s->rest + by, 0, max);
#ifdef PBL_TOUCH
  s->from = clamp(s->from + by, 0, max);
#endif
}

bool scroll_moving(const Scroll *s) {
#ifdef PBL_TOUCH
  return s->held || s->settling;
#else
  return false;
#endif
}

#ifdef PBL_TOUCH

// How far ahead a flick carries: the distance covered in this time.
#define FLICK_MS 200
#define SETTLE_MIN_MS 150
#define SETTLE_MAX_MS 500

bool scroll_drag(Scroll *s, int delta, int max) {
  s->held = true;
  int px = clamp(s->px + delta, 0, max);
  if (px == s->px) return false;
  s->px = px;
  app_mark_dirty();
  return true;
}

static void update(Animation *a, const AnimationProgress progress) {
  Scroll *s = animation_get_context(a);
  s->px = s->from + (s->rest - s->from) * progress / ANIMATION_NORMALIZED_MAX;
  app_mark_dirty();
}

static void stopped(Animation *a, bool finished, void *context) {
  ((Scroll *)context)->settling = NULL;
}

void scroll_settle(Scroll *s, int velocity, int row_h, int max) {
  static const AnimationImplementation implementation = {.update = update};
  // a button may have taken the list out of the finger's hands
  if (!s->held) return;
  s->held = false;
  int ahead = clamp(s->px + velocity * FLICK_MS / 1000, 0, max);
  s->from = s->px;
  s->rest = clamp((ahead + row_h / 2) / row_h * row_h, 0, max);
  int distance = s->rest - s->from;
  if (distance == 0) return;

  Animation *a = animation_create();
  if (!a) {
    s->px = s->rest;
    app_mark_dirty();
    return;
  }
  // easing out starts at twice the average speed, so this picks the list up
  // at the speed the finger left it
  int ms = velocity ? 2 * distance * 1000 / velocity : 0;
  animation_set_duration(a, clamp(ms, SETTLE_MIN_MS, SETTLE_MAX_MS));
  animation_set_curve(a, AnimationCurveEaseOut);
  animation_set_implementation(a, &implementation);
  animation_set_handlers(a, (AnimationHandlers){.stopped = stopped}, s);
  s->settling = a;
  animation_schedule(a);
}

bool scroll_catch(Scroll *s) {
  if (!s->settling) return false;
  stop(s);
  s->held = true;
  return true;
}

#endif  // PBL_TOUCH

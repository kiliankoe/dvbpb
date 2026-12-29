#include "tips.h"
#include "chrome.h"
#include "dvb.h"
#include "strings.h"

// 1 is the board's design, see departures.c
#define PERSIST_KEY_TIPS_SEEN 2
// Input that comes sooner was on its way already, and the tip went unread.
#define READ_SECONDS 1

static int s_seen;        // TIP_BITs
static int s_shown = -1;  // the tip on screen
static time_t s_shown_at;
static GRect s_frame;
static bool s_visit_done;

void tips_init(void) {
  // 0 when nothing is stored yet
  s_seen = persist_read_int(PERSIST_KEY_TIPS_SEEN);
}

void tips_learned(Tip tip) {
  s_visit_done = true;
  if (s_seen & TIP_BIT(tip)) return;
  s_seen |= TIP_BIT(tip);
  persist_write_int(PERSIST_KEY_TIPS_SEEN, s_seen);
}

static void finish(void) {
  if (time(NULL) - s_shown_at > READ_SECONDS) tips_learned(s_shown);
  s_shown = -1;
  s_visit_done = true;
}

void tips_draw(GContext *ctx, int offered) {
  if (s_shown >= 0 && !(offered & TIP_BIT(s_shown))) finish();
  for (int i = 0; i < TIP_COUNT && s_shown < 0 && !s_visit_done; i++) {
    if (!(offered & ~s_seen & TIP_BIT(i))) continue;
    s_shown = i;
    s_shown_at = time(NULL);
  }
  if (s_shown >= 0) s_frame = draw_pill(ctx, S->tips[s_shown], false);
}

bool tips_cover(int16_t x, int16_t y) {
  GPoint point = GPoint(x, y);
  return s_shown >= 0 && grect_contains_point(&s_frame, &point);
}

void tips_dismiss(void) {
  if (s_shown < 0) return;
  finish();
  app_mark_dirty();
}

void tips_new_visit(void) {
  s_shown = -1;
  s_visit_done = false;
}

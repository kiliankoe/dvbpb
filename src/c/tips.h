#pragma once
#include <pebble.h>

// One-time hints at what a screen doesn't show, mostly what holding Select
// does. Each comes up once per watch, on the first visit it applies to.
typedef enum {
  TIP_FAVORITE,
  TIP_VIEW,
  TIP_NEXT,
  TIP_REMINDER,
  TIP_COUNT,
} Tip;

#define TIP_BIT(tip) (1 << (tip))

void tips_init(void);
// Draws the first new one of the offered tips (TIP_BITs), one per visit.
void tips_draw(GContext *ctx, int offered);
// Whether a tip hides what is at this point.
bool tips_cover(int16_t x, int16_t y);
// Any input takes the tip away.
void tips_dismiss(void);
// Another screen came up, which may show a tip again.
void tips_new_visit(void);
// The user found it on their own, so it needs no tip any more.
void tips_learned(Tip tip);

#pragma once
#include <pebble.h>
#include "../dvb.h"

// The board's look is a user choice; each design owns its row geometry, what
// a "row" means to the cursor, and how it draws.
typedef struct {
  const char *id;  // persisted
  // localized, so it cannot be a static field
  const char *(*name)(void);
  int (*rows)(void);
  int (*per_screen)(void);
  // identity of row i, so the cursor can stay put when a refresh reorders
  void (*item_key)(int i, char *dst, size_t cap);
  bool (*selected)(Selection *out);
  void (*draw_board)(GContext *ctx);
  // height of a row, or the finger travel worth one where a row fills the screen
  int step;
#ifdef PBL_TOUCH
  // the row under y, or -1 where the board has nothing there
  int (*hit_row)(int16_t y);
  // A design may claim part of the screen for scrolling instead of picking;
  // returns the step to take, 0 to fall through to hit_row. NULL for boards
  // that want none of it.
  int (*tap_step)(int16_t y);
#endif
} Design;

#define ITEM_KEY_CAP (LINE_CAP + DIR_CAP + 16)

extern const Design design_grouped;
extern const Design design_classic;
// see HAVE_FOCUS_DESIGN in dvb.h
#ifdef HAVE_FOCUS_DESIGN
extern const Design design_focus;
#endif

// Shared by the designs whose rows are the wire's grouped rows (one row per
// line + direction).
void group_item_key(int i, char *dst, size_t cap);
bool group_selected(Selection *out);

// The clock sits in the bottom arc on round screens, where rows no longer
// fit; the picker pill takes that spot while previewing.
void draw_arc_clock(GContext *ctx);

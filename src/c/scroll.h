#pragma once
#include <pebble.h>

// A list's scroll position in pixels. A drag moves it freely, letting go
// settles it on a whole row, and buttons only ever put it on one.
typedef struct {
  int px;
  // the row it lies on, was dragged away from or is gliding to
  int rest;
#ifdef PBL_TOUCH
  int from;
  Animation *settling;
  bool held;
#endif
} Scroll;

// Jumps there, ending any glide.
void scroll_set(Scroll *s, int px);
// Moves along with rows that changed place, without disturbing a drag or glide.
void scroll_shift(Scroll *s, int by, int max);
// Under a finger or gliding.
bool scroll_moving(const Scroll *s);

#ifdef PBL_TOUCH
// False when the list was already at that end.
bool scroll_drag(Scroll *s, int delta, int max);
// Lets go of a held list, which glides to a row, further along the faster the
// finger left (in px/s).
void scroll_settle(Scroll *s, int velocity, int row_h, int max);
// Holds a gliding list where it is; false when it wasn't gliding.
bool scroll_catch(Scroll *s);
#endif

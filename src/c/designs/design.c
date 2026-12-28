#include "design.h"
#include "../chrome.h"
#include "../palette.h"
#include "../screens/departures.h"

void group_item_key(int i, char *dst, size_t cap) {
  const Board *b = departures_board();
  if (!b || i < 0 || i >= b->row_count) {
    dst[0] = '\0';
    return;
  }
  snprintf(dst, cap, "%s%c%s", b->rows[i].line, US, b->rows[i].direction);
}

bool group_selected(Selection *out) {
  const Board *b = departures_board();
  int cursor = departures_cursor();
  if (!b || cursor < 0 || cursor >= b->row_count) return false;
  const BoardRow *row = &b->rows[cursor];
  if (row->time_count == 0) return false;
  // selecting a group means following its very next trip; cancelled ones have
  // no vehicle to follow
  int slot = 0;
  for (int i = 0; i < row->time_count; i++) {
    if (!row->times[i].cancelled) {
      slot = i;
      break;
    }
  }
  out->row = *row;
  out->slot = slot;
  return true;
}

void draw_arc_clock(GContext *ctx) {
  if (!layout.round || departures_picking() >= 0) return;
  char clock[8];
  now_text(clock, sizeof(clock));
  draw_centered(ctx, clock, paint.small, paint.muted, layout.height - 18);
}

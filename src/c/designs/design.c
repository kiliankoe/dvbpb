#include "design.h"
#include <string.h>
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
  const DepTime *t = &row->times[0];
  for (int i = 0; i < row->time_count; i++) {
    if (!row->times[i].cancelled) {
      t = &row->times[i];
      break;
    }
  }
  strncpy(out->line, row->line, LINE_CAP - 1);
  out->line[LINE_CAP - 1] = '\0';
  strncpy(out->direction, row->direction, DIR_CAP - 1);
  out->direction[DIR_CAP - 1] = '\0';
  out->mot = row->mot;
  out->when = t->when;
  return true;
}

void draw_arc_clock(GContext *ctx) {
  if (!layout.round || departures_picking() >= 0) return;
  char clock[8];
  now_text(clock, sizeof(clock));
  draw_centered(ctx, clock, paint.small, paint.muted, layout.height - 18);
}

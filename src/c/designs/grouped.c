#include <string.h>
#include "../chrome.h"
#include "../palette.h"
#include "../screens/departures.h"
#include "../strings.h"
#include "design.h"

// A colored badge box with the line number, the direction and its later
// departures stacked beside it, and the next countdown large on the right.
#define ROW_H 46
#define PAD 6
#define BADGE_H (ROW_H - 2 * PAD)
#define BADGE_MAX 60

static void draw_row(GContext *ctx, const BoardRow *row, int16_t y,
                     int16_t inset, bool sel) {
  const DepTime *t0 = row->time_count > 0 ? &row->times[0] : NULL;
  bool cancelled = t0 ? t0->cancelled : true;
  GColor badge_bg =
      palette_mark(cancelled ? paint.muted : palette_mot(row->mot), sel);

  if (sel) fill(ctx, paint.fg, 0, y, layout.width, ROW_H);

  // badge: colored band running to the leading edge (the visible part starts
  // at the circle's inset on round), line number centered; keeps its color
  // when the cursor inverts the row so it stays readable
  char line[LINE_CAP + 8];
  fit_text(line, sizeof(line), row->line, paint.big, BADGE_MAX - 8);
  int line_w = text_width(line, paint.big);
  int badge_w = line_w + 12;
  if (badge_w < BADGE_H) badge_w = BADGE_H;
  if (badge_w > BADGE_MAX) badge_w = BADGE_MAX;
  fill(ctx, badge_bg, 0, y + PAD, inset + badge_w, BADGE_H);
  draw_text_at(ctx, line, paint.big, palette_badge_fg(sel),
               inset + (badge_w - line_w) / 2, y + PAD + (BADGE_H - 26) / 2);

  // next countdown, large and right-aligned: amber when delayed, gray and
  // struck when cancelled, otherwise white (inverted under the cursor)
  char next[12] = "";
  if (t0) time_text(next, sizeof(next), t0);
  int next_w = text_width(next, paint.huge);
  int16_t next_x = layout.width - inset - next_w;
  GColor next_color = sel                          ? paint.bg
                      : cancelled                  ? paint.muted
                      : (t0 && t0->delayed)        ? paint.delay
                                                   : paint.fg;
  int16_t next_y = y + (ROW_H - 30) / 2;
  draw_text_at(ctx, next, paint.huge, next_color, next_x, next_y);
  if (cancelled)
    fill(ctx, next_color, next_x - 1, next_y + 15, next_w + 2, 2);

  // direction plus its later departures, filling the gap between badge and
  // countdown; the second line drops away when there's nothing after next
  int16_t text_x = inset + badge_w + 8;
  int text_max = next_x - 8 - text_x;

  char later[48] = "";
  for (int i = 1; i < row->time_count; i++) {
    char one[12];
    time_text(one, sizeof(one), &row->times[i]);
    if (later[0]) strncat(later, " · ", sizeof(later) - strlen(later) - 1);
    strncat(later, one, sizeof(later) - strlen(later) - 1);
  }

  GColor dir_fg = sel ? paint.bg : cancelled ? paint.muted : paint.fg;
  int16_t dir_y = later[0] ? y + 5 : y + (ROW_H - 24) / 2;
  char dir[DIR_CAP + 8];
  fit_text(dir, sizeof(dir), row->direction, paint.bold, text_max);
  draw_text_at(ctx, dir, paint.bold, dir_fg, text_x, dir_y);
  if (later[0]) {
    char fitted[48 + 8];
    fit_text(fitted, sizeof(fitted), later, paint.small, text_max);
    draw_text_at(ctx, fitted, paint.small, sel ? paint.bg : paint.muted, text_x,
                 y + 26);
  }

  // occupancy strip, one bar per departure in the same order as the times
  // below, tucked in after the direction when the text column has room to
  // spare; a truncated direction never leaves any, so the strip stays away
  uint8_t levels[MAX_TIMES];
  if (occupancy_levels(row->times, row->time_count, levels)) {
    int occ_x = text_x + text_width(dir, paint.bold) + 6;
    if (occ_x + occupancy_width(row->time_count) <= text_x + text_max) {
      // centered on the 18px direction font, gray for the unknown stubs in
      // both polarities: muted reads on the black board and on the cursor bar
      draw_occupancy(ctx, levels, row->time_count, occ_x,
                     dir_y + (18 - OCC_H) / 2, dir_fg,
                     palette_mark(paint.muted, sel));
    }
  }
}

static const char *name(void) { return S->grouped; }

static int rows(void) {
  const Board *b = departures_board();
  return b ? b->row_count : 0;
}

static int per_screen(void) { return count_rows(ROW_H); }

#ifdef PBL_TOUCH
static int hit_row(int16_t y) {
  const Board *b = departures_board();
  if (!b) return -1;
  return row_at(y, ROW_H, departures_scroll(), b->row_count, per_screen());
}
#endif

static void draw_board(GContext *ctx) {
  const Board *b = departures_board();
  if (!b) return;
  int16_t y = layout.header_height + 2 - departures_scroll_offset();
  int16_t bottom = list_bottom(ROW_H, per_screen());
  for (int i = departures_scroll(); i < b->row_count && y < bottom; i++) {
    draw_row(ctx, &b->rows[i], y, list_row_inset(y, ROW_H, per_screen()),
             !departures_cursor_hidden() && i == departures_cursor());
    y += ROW_H;
  }
  trim_list(ctx, ROW_H, per_screen());
  draw_arc_clock(ctx);
}

const Design design_grouped = {
    .id = "grouped",
    .name = name,
    .rows = rows,
    .per_screen = per_screen,
    .item_key = group_item_key,
    .selected = group_selected,
    .draw_board = draw_board,
    .step = ROW_H,
#ifdef PBL_TOUCH
    .hit_row = hit_row,
#endif
};

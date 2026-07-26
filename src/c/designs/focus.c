#include <string.h>
#include "../chrome.h"
#include "../palette.h"
#include "../screens/departures.h"
#include "../strings.h"
#include "design.h"

// One departure filling the screen: big badge and countdown, direction, the
// group's later times, and the next group teased at the bottom.
//
// Compiled out where the block does not fit; see HAVE_FOCUS_DESIGN in dvb.h.
// The SDK links without --gc-sections, so guarding the body rather than just
// the design table is what actually keeps it out of those binaries.
#ifdef HAVE_FOCUS_DESIGN

// where the teaser for the next group sits, and so where the board ends
static int16_t hint_y(void) {
  return layout.height - (layout.round ? 34 : 24);
}

// the Gothic fonts have no ▼, so the scroll hint triangle is drawn by hand
static void draw_triangle(GContext *ctx, GColor color, int16_t cx,
                          int16_t cy) {
  fill(ctx, color, cx - 4, cy, 9, 2);
  fill(ctx, color, cx - 2, cy + 2, 5, 2);
  fill(ctx, color, cx, cy + 4, 1, 2);
}

static const char *name(void) { return S->focus; }

static int rows(void) {
  const Board *b = departures_board();
  return b ? b->row_count : 0;
}

static int per_screen(void) { return 1; }

#ifdef PBL_TOUCH
// One departure fills the screen, so a step is worth more here than a row is
// on the list boards; a finger's worth of travel should still cover a few.
#define STEP 56

// the board shows one departure, so a tap on it means that one
static int hit_row(int16_t y) {
  return y < hint_y() - 4 ? departures_cursor() : -1;
}

// the teaser names the next group and points at it, so tapping it goes there
// rather than opening the trip of the one still on screen
static int tap_step(int16_t y) {
  const Board *b = departures_board();
  if (y < hint_y() - 4) return 0;
  return (b && departures_cursor() + 1 < b->row_count) ? 1 : 0;
}
#endif

static void draw_board(GContext *ctx) {
  const Board *b = departures_board();
  int cursor = departures_cursor();
  if (!b || cursor < 0 || cursor >= b->row_count) return;
  const BoardRow *row = &b->rows[cursor];
  const DepTime *t0 = row->time_count > 0 ? &row->times[0] : NULL;

  int16_t hy = hint_y();
  int16_t top = layout.header_height;
  // badge block + direction + later times is ~136px tall; center it
  int16_t y = top + (hy - top - 136) / 2;
  if (y < top + 6) y = top + 6;

  int mins = t0 ? eta_minutes(t0->when) : 0;
  char num[8];
  const char *suffix = "min";
  if (mins > 60) {
    snprintf(num, sizeof(num), "%dh", mins / 60);
    suffix = NULL;
  } else {
    snprintf(num, sizeof(num), "%d", mins);
  }

  const int16_t badge_h = 56;
  int line_w = text_width(row->line, paint.big);
  int badge_w = line_w + 16;
  if (badge_w < badge_h) badge_w = badge_h;
  int num_w = text_width(num, paint.focus);
  int suf_w = suffix ? text_width(suffix, paint.bold) : 0;
  int total = badge_w + 12 + num_w + (suffix ? 4 + suf_w : 0);
  int16_t x = (layout.width - total) / 2;

  GColor badge_bg =
      (t0 && t0->cancelled) ? paint.muted : palette_mot(row->mot);
  fill(ctx, badge_bg, x, y, badge_w, badge_h);
  // this design has no cursor bar, so the badge never has to invert
  draw_text_at(ctx, row->line, paint.big, palette_badge_fg(false),
               x + (badge_w - line_w) / 2, y + (badge_h - 30) / 2);

  int16_t num_x = x + badge_w + 12;
  GColor num_color = (t0 && t0->cancelled) ? paint.muted
                     : (t0 && t0->delayed) ? paint.delay
                                           : paint.fg;
  draw_text_at(ctx, num, paint.focus, num_color, num_x,
               y + (badge_h - 46) / 2);
  if (t0 && t0->cancelled)
    fill(ctx, num_color, num_x - 2, y + badge_h / 2 - 1, num_w + 4, 3);
  // the unit hugs the number's baseline
  if (suffix)
    draw_text_at(ctx, suffix, paint.bold, num_color, num_x + num_w + 4,
                 y + badge_h - 26);
  y += badge_h + 12;

  int dir_max = layout.width - 2 * (layout.inset + circle_inset(y, y + 28));
  char dir[DIR_CAP + 8];
  fit_text(dir, sizeof(dir), row->direction, paint.big, dir_max);
  draw_centered(ctx, dir, paint.big, paint.fg, y);
  y += 36;

  // occupancy strip under the direction, one bar per departure this screen
  // names: the countdown above plus the later times below, same order
  uint8_t levels[MAX_TIMES];
  if (occupancy_levels(row->times, row->time_count, levels)) {
    int occ_w = occupancy_width(row->time_count);
    draw_occupancy(ctx, levels, row->time_count, (layout.width - occ_w) / 2, y,
                   paint.fg, paint.muted);
    y += 18;
  }

  // the group's later departures, dot-separated, struck when cancelled
  int later_count = row->time_count > 1 ? row->time_count - 1 : 0;
  if (later_count > 3) later_count = 3;
  if (later_count > 0) {
    const char *sep = " · ";
    int sep_w = text_width(sep, paint.bold);
    char texts[3][12];
    int w = 0;
    for (int i = 0; i < later_count; i++) {
      time_text(texts[i], sizeof(texts[i]), &row->times[i + 1]);
      w += text_width(texts[i], paint.bold) + (i ? sep_w : 0);
    }
    int16_t tx = (layout.width - w) / 2;
    for (int i = 0; i < later_count; i++) {
      if (i) {
        draw_text_at(ctx, sep, paint.bold, paint.muted, tx, y);
        tx += sep_w;
      }
      int sw = text_width(texts[i], paint.bold);
      draw_text_at(ctx, texts[i], paint.bold, paint.muted, tx, y);
      if (row->times[i + 1].cancelled)
        fill(ctx, paint.muted, tx - 1, y + 9, sw + 2, 2);
      tx += sw;
    }
  }

  // scroll hint: the next group teased at the bottom; the picker pill takes
  // that spot while previewing
  if (departures_picking() >= 0) return;
  if (cursor + 1 >= b->row_count) return;
  const BoardRow *n = &b->rows[cursor + 1];
  char nt[14] = "";
  if (n->time_count > 0) {
    char one[12];
    time_text(one, sizeof(one), &n->times[0]);
    snprintf(nt, sizeof(nt), "  %s", one);
  }
  int max_w =
      layout.width - 2 * (layout.inset + circle_inset(hy, hy + 16)) - 14;
  char head[LINE_CAP + DIR_CAP + 4];
  snprintf(head, sizeof(head), "%s  %s", n->line, n->direction);
  char text[LINE_CAP + DIR_CAP + 24];
  fit_text(text, sizeof(text) - sizeof(nt), head, paint.small,
           max_w - text_width(nt, paint.small));
  strncat(text, nt, sizeof(text) - strlen(text) - 1);
  int w = text_width(text, paint.small);
  int16_t x0 = (layout.width - w - 14) / 2;
  draw_triangle(ctx, paint.muted, x0 + 4, hy + 5);
  draw_text_at(ctx, text, paint.small, paint.muted, x0 + 14, hy);
}

const Design design_focus = {
    .id = "focus",
    .name = name,
    .rows = rows,
    .per_screen = per_screen,
    .item_key = group_item_key,
    .selected = group_selected,
    .draw_board = draw_board,
#ifdef PBL_TOUCH
    .step = STEP,
    .hit_row = hit_row,
    .tap_step = tap_step,
#endif
};

#endif  // HAVE_FOCUS_DESIGN

#include "../chrome.h"
#include "../palette.h"
#include "../screens/departures.h"
#include "../strings.h"
#include "design.h"

// One departure per line, no grouping: badge chip, direction, minutes.
#define ROW_H 27
#define CHIP_PAD 2
#define MAX_FLAT (MAX_BOARD_ROWS * MAX_TIMES)

typedef struct {
  uint8_t row;
  uint8_t slot;
} FlatRef;

// Flattened view of the grouped wire rows, departures with a reminder first and
// the rest by time, rebuilt only when the board is replaced so scrolling doesn't
// redo the sort.
static FlatRef s_flat[MAX_FLAT];
static int s_flat_count;
static uint32_t s_flat_gen;
// uniform badge column sized to the widest line on the board, capped so train
// identifiers can't eat the direction
static int s_col_w;

static bool goes_before(const DepTime *a, const DepTime *b) {
  if (a->reminder != b->reminder) return a->reminder;
  return a->when < b->when;
}

static const DepTime *ref_time(FlatRef ref) {
  return &departures_board()->rows[ref.row].times[ref.slot];
}

static void build_flat(void) {
  const Board *b = departures_board();
  s_flat_count = 0;
  s_col_w = 0;
  if (!b) return;
  for (int r = 0; r < b->row_count; r++) {
    int w = text_width(b->rows[r].line, paint.bold);
    if (w > s_col_w) s_col_w = w;
    for (int t = 0; t < b->rows[r].time_count && s_flat_count < MAX_FLAT; t++) {
      s_flat[s_flat_count].row = r;
      s_flat[s_flat_count].slot = t;
      s_flat_count++;
    }
  }
  if (s_col_w > 56) s_col_w = 56;
  // insertion sort; the list is short and nearly ordered
  for (int i = 1; i < s_flat_count; i++) {
    FlatRef key = s_flat[i];
    int j = i - 1;
    while (j >= 0 && goes_before(ref_time(key), ref_time(s_flat[j]))) {
      s_flat[j + 1] = s_flat[j];
      j--;
    }
    s_flat[j + 1] = key;
  }
}

static void sync_flat(void) {
  uint32_t gen = departures_generation();
  if (gen == s_flat_gen) return;
  s_flat_gen = gen;
  build_flat();
}

static const BoardRow *flat_row(int i) {
  return &departures_board()->rows[s_flat[i].row];
}

static const DepTime *flat_time(int i) {
  return ref_time(s_flat[i]);
}

static const char *name(void) { return S->classic; }

static int rows(void) {
  sync_flat();
  return s_flat_count;
}

static int per_screen(void) { return count_rows(ROW_H); }

#ifdef PBL_TOUCH
static int hit_row(int16_t y) {
  sync_flat();
  return row_at(y, ROW_H, departures_scroll(), s_flat_count, per_screen());
}
#endif

static void item_key(int i, char *dst, size_t cap) {
  sync_flat();
  if (i < 0 || i >= s_flat_count) {
    dst[0] = '\0';
    return;
  }
  snprintf(dst, cap, "%s%c%s%c%ld", flat_row(i)->line, US,
           flat_row(i)->direction, US, (long)flat_time(i)->scheduled);
}

static bool selected(Selection *out) {
  sync_flat();
  int cursor = departures_cursor();
  if (cursor < 0 || cursor >= s_flat_count) return false;
  out->row = *flat_row(cursor);
  out->slot = s_flat[cursor].slot;
  return true;
}

static void draw_board(GContext *ctx) {
  sync_flat();

  // not always the first row, a departure with a reminder may sit above it
  int next = 0;
  for (int i = 1; i < s_flat_count; i++) {
    if (flat_time(i)->when < flat_time(next)->when) next = i;
  }

  int16_t y = layout.header_height + 2 - departures_scroll_offset();
  int16_t bottom = list_bottom(ROW_H, per_screen());
  for (int i = departures_scroll(); i < s_flat_count && y < bottom; i++) {
    int16_t inset = list_row_inset(y, ROW_H, per_screen());
    const BoardRow *row = flat_row(i);
    const DepTime *t = flat_time(i);
    bool sel = !departures_cursor_hidden() && i == departures_cursor();
    // the chip runs to the display edge; on round screens the visible part
    // starts at the circle, so only the text needs the inset
    int16_t badge_end = inset + s_col_w + 10;
    if (sel) fill(ctx, paint.fg, 0, y, layout.width, ROW_H);
    // the chip keeps its colors when selected, so the line stays readable
    GColor chip_bg =
        palette_mark(t->cancelled ? paint.muted : palette_mot(row->mot), sel);
    fill(ctx, chip_bg, 0, y + CHIP_PAD, badge_end, ROW_H - 2 * CHIP_PAD);

    char line[LINE_CAP + 8];
    fit_text(line, sizeof(line), row->line, paint.bold, s_col_w + 4);
    int lw = text_width(line, paint.bold);
    draw_text_at(ctx, line, paint.bold, palette_badge_fg(sel),
                 inset + (s_col_w > lw ? (s_col_w - lw) / 2 : 0), y + 4);

    char eta[12];
    time_text(eta, sizeof(eta), t);
    int tw = text_width(eta, paint.bold);
    int16_t tx = layout.width - inset - tw;
    // amber only on the very next departure, like the grouped board
    GColor eta_color = sel                        ? paint.bg
                       : t->cancelled             ? paint.muted
                       : (i == next && t->delayed) ? paint.delay
                                                  : paint.fg;
    draw_text_at(ctx, eta, paint.bold, eta_color, tx, y + 4);
    if (t->cancelled) fill(ctx, eta_color, tx - 1, y + 13, tw + 2, 2);

    GFont dir_font = sel ? paint.bold : paint.regular;
    char dir[DIR_CAP + 8];
    fit_text(dir, sizeof(dir), row->direction, dir_font,
             tx - 6 - (badge_end + 8));
    draw_text_at(ctx, dir, dir_font,
                 sel ? paint.bg : t->cancelled ? paint.muted : paint.fg,
                 badge_end + 8, y + 4);
    y += ROW_H;
  }
  trim_list(ctx, ROW_H, per_screen());
  draw_arc_clock(ctx);
}

const Design design_classic = {
    .id = "classic",
    .name = name,
    .rows = rows,
    .per_screen = per_screen,
    .item_key = item_key,
    .selected = selected,
    .draw_board = draw_board,
    .step = ROW_H,
#ifdef PBL_TOUCH
    .hit_row = hit_row,
#endif
};

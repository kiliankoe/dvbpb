#include "departures.h"
#include <string.h>
#include "../chrome.h"
#include "../designs/design.h"
#include "../palette.h"
#include "../strings.h"

#define PERSIST_KEY_DESIGN 1

// The board's look is a user choice: long-press Select opens a picker that
// previews each design with the live board; the choice persists on-watch.
static const Design *const DESIGNS[] = {
    &design_grouped,
#ifdef HAVE_FOCUS_DESIGN
    &design_focus,
#endif
    &design_classic,
};
#define DESIGN_COUNT ((int)ARRAY_LENGTH(DESIGNS))

static struct {
  Screen base;
  Board board;
  bool has_board;
  const char *error;
  int scroll;
  int cursor;
  char pending_title[BOARD_NAME_CAP];
  int design_index;
  int picking;  // -1 when not previewing
  uint32_t generation;
  // A finger scrolls the board itself, so the cursor — a button-input idea —
  // steps aside until a button asks for it back.
  bool cursor_hidden;
  void (*on_select)(const Selection *);
} d;

static const Design *design(void) {
  return DESIGNS[d.picking >= 0 ? d.picking : d.design_index];
}

static int load_design(void) {
  char id[16];
  if (persist_exists(PERSIST_KEY_DESIGN) &&
      persist_read_string(PERSIST_KEY_DESIGN, id, sizeof(id)) > 0) {
    for (int i = 0; i < DESIGN_COUNT; i++) {
      if (strcmp(DESIGNS[i]->id, id) == 0) return i;
    }
  }
  return 0;
}

const Board *departures_board(void) { return d.has_board ? &d.board : NULL; }
bool departures_has_board(void) { return d.has_board; }
int departures_cursor(void) { return d.cursor; }
int departures_scroll(void) { return d.scroll; }
int departures_picking(void) { return d.picking; }
bool departures_cursor_hidden(void) { return d.cursor_hidden; }
uint32_t departures_generation(void) { return d.generation; }

const char *departures_stop_id(void) {
  return d.has_board ? d.board.stop_id : NULL;
}

int departures_age(void) {
  if (!d.has_board) return 0;
  return (int)(time(NULL) - d.board.received);
}

// scroll ahead: keep one row of preview beyond the cursor until the list can
// scroll no further
static void follow(void) {
  int per = design()->per_screen();
  if (per <= 1) {
    d.scroll = d.cursor;
    return;
  }
  int s = d.scroll;
  if (s < d.cursor + 2 - per) s = d.cursor + 2 - per;
  if (s > d.cursor - 1) s = d.cursor - 1;
  int max = design()->rows() - per;
  if (s > max) s = max;
  if (s < 0) s = 0;
  d.scroll = s;
}

void departures_reset(const char *title) {
  d.has_board = false;
  d.error = NULL;
  d.scroll = 0;
  d.cursor = 0;
  d.cursor_hidden = false;
  if (title) {
    strncpy(d.pending_title, title, BOARD_NAME_CAP - 1);
    d.pending_title[BOARD_NAME_CAP - 1] = '\0';
  } else {
    d.pending_title[0] = '\0';
  }
}

void departures_set_board(const Board *board) {
  // a refresh reorders the board; hold position on the item that anchors the
  // view — the cursor normally, the top visible row while the cursor is
  // hidden — unless that sat at the top, which should track the soonest
  int anchor = d.cursor_hidden ? d.scroll : d.cursor;
  char prev_key[ITEM_KEY_CAP] = "";
  if (d.has_board && anchor > 0)
    design()->item_key(anchor, prev_key, sizeof(prev_key));

  d.board = *board;
  d.has_board = true;
  d.error = NULL;
  d.generation++;

  int idx = 0;
  if (prev_key[0]) {
    char key[ITEM_KEY_CAP];
    int count = design()->rows();
    for (int i = 0; i < count; i++) {
      design()->item_key(i, key, sizeof(key));
      if (strcmp(key, prev_key) == 0) {
        idx = i;
        break;
      }
    }
  }
  if (d.cursor_hidden) {
    int max = design()->rows() - design()->per_screen();
    if (max < 0) max = 0;
    d.scroll = idx < max ? idx : max;
  } else {
    d.cursor = idx;
    if (idx == 0) {
      d.scroll = 0;
    } else {
      follow();
    }
  }
  app_mark_dirty();
}

static void set_error(Screen *scr, const char *reason) {
  if (!d.has_board) d.error = reason;
  app_mark_dirty();
}

static void on_button(Screen *scr, ButtonAction which) {
  if (d.picking >= 0) {
    if (which == BTN_DOWN) {
      d.picking = (d.picking + 1) % DESIGN_COUNT;
    } else if (which == BTN_UP) {
      d.picking = (d.picking + DESIGN_COUNT - 1) % DESIGN_COUNT;
    } else if (which == BTN_SELECT || which == BTN_SELECT_LONG) {
      d.design_index = d.picking;
      d.picking = -1;
      // no persistence is survivable, the choice still holds for this run
      persist_write_string(PERSIST_KEY_DESIGN, DESIGNS[d.design_index]->id);
    } else {
      return;
    }
    // cursor semantics differ per design (groups vs single departures)
    d.cursor = 0;
    d.scroll = 0;
    d.cursor_hidden = false;
    app_mark_dirty();
    return;
  }

  if (which == BTN_SELECT_LONG) {
    d.picking = d.design_index;
    d.cursor = 0;
    d.scroll = 0;
    d.cursor_hidden = false;
    app_mark_dirty();
    return;
  }

  if (!d.has_board || d.board.row_count == 0) return;

#ifdef PBL_TOUCH
  // Nothing on screen is selected after a finger scroll, so the first press
  // only brings the cursor back, to the middle of the view where the eye
  // already is, rather than opening a departure the user cannot see.
  if (d.cursor_hidden) {
    int count = design()->rows();
    int rows = design()->per_screen();
    if (rows > count - d.scroll) rows = count - d.scroll;
    d.cursor = d.scroll + rows / 2;
    if (d.cursor > count - 1) d.cursor = count - 1;
    d.cursor_hidden = false;
    app_mark_dirty();
    return;
  }
#endif

  if (which == BTN_SELECT) {
    Selection sel;
    if (design()->selected(&sel) && d.on_select) d.on_select(&sel);
    return;
  }

  int count = design()->rows();
  int prev = d.cursor;
  if (which == BTN_DOWN && d.cursor < count - 1) d.cursor++;
  else if (which == BTN_UP && d.cursor > 0) d.cursor--;
  // a hold parked against either end has nothing to redraw
  if (d.cursor == prev) return;
  follow();
  app_mark_dirty();
}

// Back cancels the picker instead of popping the screen.
static bool on_back(Screen *scr) {
  if (d.picking < 0) return false;
  d.picking = -1;
  d.cursor = 0;
  d.scroll = 0;
  app_mark_dirty();
  return true;
}

static void tick(Screen *scr) { app_mark_dirty(); }

#ifdef PBL_TOUCH
static int scroll_step(Screen *scr) { return design()->step; }

static void drag_by(Screen *scr, int dir) {
  // While previewing, a drag cycles the designs the way Up and Down do. And
  // the focus board shows one departure at a time, so its view *is* the
  // cursor: there is no highlight to lose and nothing to decouple.
  if (d.picking >= 0 || design()->per_screen() <= 1) {
    on_button(scr, dir > 0 ? BTN_DOWN : BTN_UP);
    return;
  }
  if (!d.has_board || d.board.row_count == 0) return;
  int max = design()->rows() - design()->per_screen();
  if (max < 0) max = 0;
  int s = d.scroll + dir;
  if (s > max) s = max;
  if (s < 0) s = 0;
  // a drag parked against either end changes nothing, and should not blank the
  // cursor on a board too short to scroll at all
  if (s == d.scroll) return;
  d.scroll = s;
  d.cursor_hidden = true;
  app_mark_dirty();
}

static void on_tap(Screen *scr, int16_t y) {
  // while previewing, a tap anywhere takes the design that's on show
  if (d.picking >= 0) {
    on_button(scr, BTN_SELECT);
    return;
  }
  if (!d.has_board || d.board.row_count == 0) return;
  // a design may claim part of the screen for scrolling instead — the focus
  // board's teaser for the next group being the one that does
  int step = design()->tap_step ? design()->tap_step(y) : 0;
  if (step) {
    on_button(scr, step > 0 ? BTN_DOWN : BTN_UP);
    return;
  }
  int i = design()->hit_row(y);
  if (i < 0) return;
  d.cursor = i;
  d.cursor_hidden = false;
  follow();
  Selection sel;
  if (design()->selected(&sel) && d.on_select) d.on_select(&sel);
}

static void on_long_press(Screen *scr, int16_t y) {
  // the picker takes a hold to open, and a tap to settle
  if (d.picking < 0) on_button(scr, BTN_SELECT_LONG);
}
#endif

static void draw(Screen *scr, GContext *ctx) {
  char clock[8];
  now_text(clock, sizeof(clock));
  fill(ctx, paint.bg, 0, 0, layout.width, layout.height);

  const char *title = d.has_board          ? d.board.stop
                      : d.pending_title[0] ? d.pending_title
                                           : "DVB";
  draw_header(ctx, title, clock, paint.fg, paint.bg);

  int16_t top = layout.header_height + 2;
  if (d.error) {
    draw_centered(ctx, d.error, paint.small, paint.muted, top + 20);
  } else if (!d.has_board) {
    draw_centered(ctx, S->loading, paint.regular, paint.muted, top + 20);
  } else if (d.board.total == 0) {
    draw_centered(ctx, S->no_departures, paint.regular, paint.muted, top + 20);
  } else {
    design()->draw_board(ctx);
  }

  if (d.picking >= 0) {
    // picker pill over the live preview
    const char *name = DESIGNS[d.picking]->name();
    int w = text_width(name, paint.bold);
    int16_t py = layout.height - (layout.round ? 48 : 32);
    int16_t px = (layout.width - w - 20) / 2;
    fill(ctx, paint.fg, px, py, w + 20, 24);
    draw_text_at(ctx, name, paint.bold, paint.bg, px + 10, py + 2);
  }
}

Screen *departures_screen(void) {
  d.base.draw = draw;
  d.base.on_button = on_button;
  d.base.on_back = on_back;
  d.base.tick = tick;
  d.base.set_error = set_error;
#ifdef PBL_TOUCH
  d.base.scroll_step = scroll_step;
  d.base.drag_by = drag_by;
  d.base.on_tap = on_tap;
  d.base.on_long_press = on_long_press;
#endif
  d.picking = -1;
  d.design_index = load_design();
  return &d.base;
}

void departures_set_callback(void (*on_select)(const Selection *)) {
  d.on_select = on_select;
}

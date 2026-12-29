#include "departures.h"
#include <string.h>
#include "../chrome.h"
#include "../designs/design.h"
#include "../palette.h"
#include "../scroll.h"
#include "../strings.h"
#include "../tips.h"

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
  Scroll scroll;
  int cursor;
  char pending_title[BOARD_NAME_CAP];
  int design_index;
  int picking;  // -1 when not previewing
  uint32_t generation;
  // A finger scrolls the board itself, so the cursor — a button-input idea —
  // steps aside until a button asks for it back.
  bool cursor_hidden;
  // Scheduled time of the departure the cursor was on in the first row, kept
  // as refreshes move both down the board. 0 once it has left or the user moves
  // the cursor.
  time_t first;
  void (*on_select)(const Selection *);
} d;

static const Design *design(void) {
  return DESIGNS[d.picking >= 0 ? d.picking : d.design_index];
}

static int load_design(void) {
  char id[16];
  if (persist_exists(PERSIST_KEY_DESIGN) &&
      persist_read_string(PERSIST_KEY_DESIGN, id, sizeof(id)) > 0) {
    tips_learned(TIP_VIEW);
    for (int i = 0; i < DESIGN_COUNT; i++) {
      if (strcmp(DESIGNS[i]->id, id) == 0) return i;
    }
  }
  return 0;
}

const Board *departures_board(void) { return d.has_board ? &d.board : NULL; }
bool departures_has_board(void) { return d.has_board; }
int departures_cursor(void) { return d.cursor; }
int departures_scroll(void) { return d.scroll.px / design()->step; }
int departures_scroll_offset(void) { return d.scroll.px % design()->step; }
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

static void set_top_row(int row) {
  scroll_set(&d.scroll, row * design()->step);
}

static int max_scroll(void) {
  int hidden = design()->rows() - design()->per_screen();
  return hidden > 0 ? hidden * design()->step : 0;
}

// scroll ahead: keep one row of preview beyond the cursor until the list can
// scroll no further
static void follow(void) {
  int per = design()->per_screen();
  if (per <= 1) {
    set_top_row(d.cursor);
    return;
  }
  int s = departures_scroll();
  if (s < d.cursor + 2 - per) s = d.cursor + 2 - per;
  if (s > d.cursor - 1) s = d.cursor - 1;
  int max = design()->rows() - per;
  if (s > max) s = max;
  if (s < 0) s = 0;
  set_top_row(s);
}

static void to_top(void) {
  d.cursor = 0;
  d.cursor_hidden = false;
  d.first = 0;
  set_top_row(0);
}

void departures_reset(const char *title) {
  d.has_board = false;
  d.error = NULL;
  to_top();
  if (title) {
    strncpy(d.pending_title, title, BOARD_NAME_CAP - 1);
    d.pending_title[BOARD_NAME_CAP - 1] = '\0';
  } else {
    d.pending_title[0] = '\0';
  }
}

// scheduled time of the departure under the cursor, 0 without one
static time_t selected_time(void) {
  Selection sel;
  if (!d.has_board) return 0;
  return design()->selected(&sel) ? sel.row.times[sel.slot].scheduled : 0;
}

// whether the line under the cursor still has it, be it cancelled
static bool still_listed(time_t scheduled) {
  Selection sel;
  if (!design()->selected(&sel)) return false;
  for (int i = 0; i < sel.row.time_count; i++) {
    if (sel.row.times[i].scheduled == scheduled) return true;
  }
  return false;
}

void departures_set_board(const Board *board) {
  // a refresh reorders the board; hold position on the item that anchors the
  // view — the cursor normally, the top visible row while the cursor is
  // hidden. A view scrolled to the top stays there, and a cursor from the first
  // row only sticks to its departure until that has left: following the line
  // to its next one would lose sight of what leaves soonest.
  int anchor = d.cursor_hidden ? departures_scroll() : d.cursor;
  char prev_key[ITEM_KEY_CAP] = "";
  if (d.has_board && (anchor > 0 || !d.cursor_hidden))
    design()->item_key(anchor, prev_key, sizeof(prev_key));
  if (!d.cursor_hidden && anchor == 0 && !d.first) d.first = selected_time();

  d.board = *board;
  d.has_board = true;
  d.error = NULL;
  d.generation++;

  // an item that left the board leaves the view where it was
  int count = design()->rows();
  int idx = anchor < count ? anchor : count - 1;
  if (idx < 0) idx = 0;
  bool found = false;
  if (prev_key[0]) {
    char key[ITEM_KEY_CAP];
    for (int i = 0; i < count; i++) {
      design()->item_key(i, key, sizeof(key));
      if (strcmp(key, prev_key) == 0) {
        idx = i;
        found = true;
        break;
      }
    }
  }
  if (d.cursor_hidden) {
    scroll_shift(&d.scroll, (idx - anchor) * design()->step, max_scroll());
  } else {
    d.cursor = idx;
    if (d.first && !(found && still_listed(d.first))) {
      to_top();
    } else if (idx == 0) {
      set_top_row(0);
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
    to_top();
    app_mark_dirty();
    return;
  }

  if (which == BTN_SELECT_LONG) {
    tips_learned(TIP_VIEW);
    d.picking = d.design_index;
    to_top();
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
    // a press may land while the board is still between two rows
    set_top_row(departures_scroll());
    if (rows > count - departures_scroll()) rows = count - departures_scroll();
    d.cursor = departures_scroll() + rows / 2;
    if (d.cursor > count - 1) d.cursor = count - 1;
    d.cursor_hidden = false;
    d.first = 0;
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
  d.first = 0;
  follow();
  app_mark_dirty();
}

// Back cancels the picker instead of popping the screen.
static bool on_back(Screen *scr) {
  if (d.picking < 0) return false;
  d.picking = -1;
  to_top();
  app_mark_dirty();
  return true;
}

static void tick(Screen *scr) { app_mark_dirty(); }

static int tips(Screen *scr) {
  bool ready = d.has_board && d.board.row_count > 0 && d.picking < 0;
  return ready ? TIP_BIT(TIP_VIEW) : 0;
}

#ifdef PBL_TOUCH
// While previewing, a drag cycles the designs the way Up and Down do. And the
// focus board shows one departure at a time, so its view *is* the cursor.
static bool steps(void) {
  return d.picking >= 0 || design()->per_screen() <= 1;
}

static int scroll_step(Screen *scr) { return steps() ? design()->step : 0; }

static void drag_by(Screen *scr, int dir) {
  on_button(scr, dir > 0 ? BTN_DOWN : BTN_UP);
}

static bool catch_scroll(Screen *scr) { return scroll_catch(&d.scroll); }

static void scroll_by(Screen *scr, int delta) {
  // a board too short to scroll keeps its cursor
  if (d.has_board && scroll_drag(&d.scroll, delta, max_scroll()))
    d.cursor_hidden = true;
}

static void release_scroll(Screen *scr, int velocity) {
  if (d.has_board && !steps())
    scroll_settle(&d.scroll, velocity, design()->step, max_scroll());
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
  if (d.cursor_hidden || i != d.cursor) d.first = 0;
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
  draw_header(ctx, title, clock, paint.fg, paint.bg, false);

  if (d.picking >= 0) draw_pill(ctx, DESIGNS[d.picking]->name(), false);
}

Screen *departures_screen(void) {
  d.base.draw = draw;
  d.base.on_button = on_button;
  d.base.on_back = on_back;
  d.base.tick = tick;
  d.base.set_error = set_error;
  d.base.tips = tips;
#ifdef PBL_TOUCH
  d.base.scroll_step = scroll_step;
  d.base.drag_by = drag_by;
  d.base.catch_scroll = catch_scroll;
  d.base.scroll_by = scroll_by;
  d.base.release_scroll = release_scroll;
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

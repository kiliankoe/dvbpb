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
#ifndef PBL_PLATFORM_FLINT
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
  if (title) {
    strncpy(d.pending_title, title, BOARD_NAME_CAP - 1);
    d.pending_title[BOARD_NAME_CAP - 1] = '\0';
  } else {
    d.pending_title[0] = '\0';
  }
}

void departures_set_board(const Board *board) {
  // a refresh reorders the board; keep the cursor on the item it was on,
  // unless it sat at the top (then it should track the soonest)
  char prev_key[ITEM_KEY_CAP] = "";
  if (d.has_board && d.cursor > 0)
    design()->item_key(d.cursor, prev_key, sizeof(prev_key));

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
  d.cursor = idx;
  if (idx == 0) {
    d.scroll = 0;
  } else {
    follow();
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
    app_mark_dirty();
    return;
  }

  if (which == BTN_SELECT_LONG) {
    d.picking = d.design_index;
    d.cursor = 0;
    d.scroll = 0;
    app_mark_dirty();
    return;
  }

  if (!d.has_board || d.board.row_count == 0) return;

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
  d.picking = -1;
  d.design_index = load_design();
  return &d.base;
}

void departures_set_callback(void (*on_select)(const Selection *)) {
  d.on_select = on_select;
}

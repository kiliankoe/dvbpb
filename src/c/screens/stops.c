#include "stops.h"
#include <string.h>
#include "../chrome.h"
#include "../palette.h"
#include "../scroll.h"
#include "../strings.h"
#include "../tips.h"

static struct {
  Screen base;
  Stop stops[MAX_STOPS];
  int count;
  int total;
  bool loaded;
  const char *error;
  int cursor;
  Scroll scroll;
  // A finger scrolls the list itself, so the cursor — a button-input idea —
  // steps aside until a button asks for it back.
  bool cursor_hidden;
  void (*on_select)(const Stop *);
  void (*on_toggle_fav)(const Stop *);
} s;

static void dist_text(char *dst, size_t cap, int32_t metres) {
  if (metres < 1000) {
    snprintf(dst, cap, "%dm", (int)metres);
    return;
  }
  int tenths = (metres + 50) / 100;  // rounded, like the JS toFixed(1)
  snprintf(dst, cap, "%d.%dkm", tenths / 10, tenths % 10);
}

// the system fonts have no star glyph, so favourites get a small diamond
static void draw_fav_mark(GContext *ctx, GColor color, int16_t x, int16_t cy) {
  for (int i = 0; i < 7; i++) {
    int w = 7 - (i > 3 ? i - 3 : 3 - i) * 2;
    fill(ctx, color, x + ((7 - w) / 2), cy - 3 + i, w, 1);
  }
}

static int top_row(void) { return s.scroll.px / layout.row_height; }

static void set_top_row(int row) {
  scroll_set(&s.scroll, row * layout.row_height);
}

static int max_scroll(void) {
  int hidden = s.count - list_rows();
  return hidden > 0 ? hidden * layout.row_height : 0;
}

// scroll ahead: keep one row of preview beyond the cursor until the list can
// scroll no further
static void follow(void) {
  int rows = list_rows();
  int t = top_row();
  if (t < s.cursor + 2 - rows) t = s.cursor + 2 - rows;
  if (t > s.cursor - 1) t = s.cursor - 1;
  int max = s.count - rows;
  if (t > max) t = max;
  if (t < 0) t = 0;
  set_top_row(t);
}

void stops_set(const Stop *list, int count, int total) {
  // a favourite toggle re-sends the list reordered; hold position on the stop
  // that anchors the view — the cursor normally, the top visible row while
  // the cursor is hidden
  int anchor = s.cursor_hidden ? top_row() : s.cursor;
  char prev_id[STOP_ID_CAP] = "";
  if (s.loaded && anchor < s.count) {
    strncpy(prev_id, s.stops[anchor].id, STOP_ID_CAP - 1);
    prev_id[STOP_ID_CAP - 1] = '\0';
  }

  if (count > MAX_STOPS) count = MAX_STOPS;
  memcpy(s.stops, list, sizeof(Stop) * count);
  s.count = count;
  s.total = total;
  s.loaded = true;
  s.error = NULL;

  int idx = -1;
  if (prev_id[0]) {
    for (int i = 0; i < count; i++) {
      if (strcmp(s.stops[i].id, prev_id) == 0) {
        idx = i;
        break;
      }
    }
  }
  if (idx < 0) {
    idx = anchor;
    if (idx > count - 1) idx = count - 1;
    if (idx < 0) idx = 0;
  }
  if (s.cursor_hidden) {
    scroll_shift(&s.scroll, (idx - anchor) * layout.row_height, max_scroll());
  } else {
    s.cursor = idx;
    follow();
  }
  app_mark_dirty();
}

bool stops_has_data(void) { return s.loaded; }

static void set_error(Screen *scr, const char *reason) {
  s.error = reason;
  app_mark_dirty();
}

static void toggle_fav(const Stop *stop) {
  tips_learned(TIP_FAVORITE);
  if (s.on_toggle_fav) s.on_toggle_fav(stop);
}

static void on_button(Screen *scr, ButtonAction which) {
  if (s.count == 0) return;
#ifdef PBL_TOUCH
  // Nothing on screen is selected after a finger scroll, so the first press of
  // any button only brings the cursor back, to the middle of the view where
  // the eye already is. Opening or favouriting a stop the user cannot see
  // would be worse than costing them one press.
  if (s.cursor_hidden) {
    int rows = list_rows();
    // a press may land while the list is still between two rows
    set_top_row(top_row());
    if (rows > s.count - top_row()) rows = s.count - top_row();
    s.cursor = top_row() + rows / 2;
    if (s.cursor > s.count - 1) s.cursor = s.count - 1;
    s.cursor_hidden = false;
    app_mark_dirty();
    return;
  }
#endif
  const Stop *stop = &s.stops[s.cursor];
  if (which == BTN_SELECT) {
    if (s.on_select) s.on_select(stop);
    return;
  }
  if (which == BTN_SELECT_LONG) {
    toggle_fav(stop);
    return;
  }
  int prev = s.cursor;
  if (which == BTN_DOWN && s.cursor < s.count - 1) s.cursor++;
  else if (which == BTN_UP && s.cursor > 0) s.cursor--;
  // a hold parked against either end has nothing to redraw
  if (s.cursor == prev) return;
  follow();
  app_mark_dirty();
}

#ifdef PBL_TOUCH
static bool catch_scroll(Screen *scr) { return scroll_catch(&s.scroll); }

static void scroll_by(Screen *scr, int delta) {
  // a list too short to scroll keeps its cursor
  if (scroll_drag(&s.scroll, delta, max_scroll())) s.cursor_hidden = true;
}

static void release_scroll(Screen *scr, int velocity) {
  scroll_settle(&s.scroll, velocity, layout.row_height, max_scroll());
}

static int hit_row(int16_t y) {
  if (s.count == 0) return -1;
  return row_at(y, layout.row_height, top_row(), s.count, list_rows());
}

// A tap selects what it lands on rather than walking the cursor there first.
// It does put the cursor on that row, so backing out lands where you left off
// and the highlight marks the stop you just came from.
static void on_tap(Screen *scr, int16_t y) {
  int i = hit_row(y);
  if (i < 0) return;
  s.cursor = i;
  s.cursor_hidden = false;
  follow();
  if (s.on_select) s.on_select(&s.stops[i]);
}

static void on_long_press(Screen *scr, int16_t y) {
  int i = hit_row(y);
  if (i < 0) return;
  s.cursor = i;
  s.cursor_hidden = false;
  follow();
  app_mark_dirty();
  toggle_fav(&s.stops[i]);
}
#endif

static void draw(Screen *scr, GContext *ctx) {
  char clock[8];
  now_text(clock, sizeof(clock));
  fill(ctx, paint.bg, 0, 0, layout.width, layout.height);
  int16_t top = layout.header_height + 2;
  if (s.error) {
    draw_centered(ctx, s.error, paint.small, paint.muted, top + 20);
  } else if (!s.loaded) {
    draw_centered(ctx, S->searching, paint.regular, paint.muted, top + 20);
  } else if (s.total == 0) {
    draw_centered(ctx, S->no_stops, paint.regular, paint.muted, top + 20);
  } else {
    int16_t bottom = list_bottom(layout.row_height, list_rows());
    int16_t y = top - s.scroll.px % layout.row_height;
    for (int i = top_row(); i < s.count && y < bottom; i++) {
      int16_t inset = list_row_inset(y, layout.row_height, list_rows());
      const Stop *stop = &s.stops[i];
      bool selected = !s.cursor_hidden && i == s.cursor;
      if (selected)
        fill(ctx, paint.fg, 0, y, layout.width, layout.row_height);
      GColor fg = selected ? paint.bg : paint.fg;
      int16_t x = inset + 2;
      if (stop->fav) {
        draw_fav_mark(ctx, palette_mark(paint.delay, selected), x,
                      y + layout.row_height / 2);
        x += 12;
      }
      draw_text_at(ctx, stop->name, selected ? paint.bold : paint.regular, fg,
                   x, y + 2);
      if (stop->distance >= 0) {
        char dist[12];
        dist_text(dist, sizeof(dist), stop->distance);
        int dist_w = text_width(dist, paint.small);
        // blank the name where it would run under the distance
        if (!selected)
          fill(ctx, paint.bg, layout.width - inset - dist_w - 6, y, dist_w + 6,
               layout.row_height);
        draw_text_at(ctx, dist, paint.small, selected ? paint.bg : paint.muted,
                     layout.width - inset - dist_w, y + 6);
      }
      y += layout.row_height;
    }
    trim_list(ctx, layout.row_height, list_rows());
  }
  draw_header(ctx, S->nearby, clock, paint.fg, paint.bg, false);
  if (layout.round) {
    // clock in the bottom arc, where rows no longer fit
    draw_centered(ctx, clock, paint.small, paint.muted, layout.height - 18);
  }
}

static void tick(Screen *scr) {}

static int tips(Screen *scr) {
  // favorites come first, and holding Select on one removes it
  bool ready = !s.error && s.count > 0 && !s.stops[0].fav;
  return ready ? TIP_BIT(TIP_FAVORITE) : 0;
}

Screen *stops_screen(void) {
  s.base.draw = draw;
  s.base.on_button = on_button;
  s.base.on_back = NULL;
  s.base.tick = tick;
  s.base.set_error = set_error;
  s.base.tips = tips;
#ifdef PBL_TOUCH
  s.base.catch_scroll = catch_scroll;
  s.base.scroll_by = scroll_by;
  s.base.release_scroll = release_scroll;
  s.base.on_tap = on_tap;
  s.base.on_long_press = on_long_press;
#endif
  return &s.base;
}

void stops_set_callbacks(void (*on_select)(const Stop *),
                         void (*on_toggle_fav)(const Stop *)) {
  s.on_select = on_select;
  s.on_toggle_fav = on_toggle_fav;
}

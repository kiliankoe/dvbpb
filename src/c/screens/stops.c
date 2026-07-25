#include "stops.h"
#include <string.h>
#include "../chrome.h"
#include "../palette.h"
#include "../strings.h"

static struct {
  Screen base;
  Stop stops[MAX_STOPS];
  int count;
  int total;
  bool loaded;
  const char *error;
  int cursor;
  int top;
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

// scroll ahead: keep one row of preview beyond the cursor until the list can
// scroll no further
static void follow(void) {
  int rows = list_rows();
  int t = s.top;
  if (t < s.cursor + 2 - rows) t = s.cursor + 2 - rows;
  if (t > s.cursor - 1) t = s.cursor - 1;
  int max = s.count - rows;
  if (t > max) t = max;
  if (t < 0) t = 0;
  s.top = t;
}

void stops_set(const Stop *list, int count, int total) {
  // a favourite toggle re-sends the list reordered; keep the cursor on the
  // stop it was on
  char prev_id[STOP_ID_CAP] = "";
  if (s.loaded && s.cursor < s.count) {
    strncpy(prev_id, s.stops[s.cursor].id, STOP_ID_CAP - 1);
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
    idx = s.cursor;
    if (idx > count - 1) idx = count - 1;
    if (idx < 0) idx = 0;
  }
  s.cursor = idx;
  follow();
  app_mark_dirty();
}

bool stops_has_data(void) { return s.loaded; }

static void set_error(Screen *scr, const char *reason) {
  s.error = reason;
  app_mark_dirty();
}

static void on_button(Screen *scr, ButtonAction which) {
  if (s.count == 0) return;
  const Stop *stop = &s.stops[s.cursor];
  if (which == BTN_SELECT) {
    if (s.on_select) s.on_select(stop);
    return;
  }
  if (which == BTN_SELECT_LONG) {
    if (s.on_toggle_fav) s.on_toggle_fav(stop);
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

static void draw(Screen *scr, GContext *ctx) {
  char clock[8];
  now_text(clock, sizeof(clock));
  fill(ctx, paint.bg, 0, 0, layout.width, layout.height);
  draw_header(ctx, S->nearby, clock, paint.fg, paint.bg);

  int16_t top = layout.header_height + 2;
  if (s.error) {
    draw_centered(ctx, s.error, paint.small, paint.muted, top + 20);
  } else if (!s.loaded) {
    draw_centered(ctx, S->searching, paint.regular, paint.muted, top + 20);
  } else if (s.total == 0) {
    draw_centered(ctx, S->no_stops, paint.regular, paint.muted, top + 20);
  } else {
    int16_t y = top;
    for (int i = s.top; i < s.count; i++) {
      int16_t inset = row_inset(y, layout.row_height);
      if (inset < 0) break;
      const Stop *stop = &s.stops[i];
      bool selected = i == s.cursor;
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
  }
  if (layout.round) {
    // clock in the bottom arc, where rows no longer fit
    draw_centered(ctx, clock, paint.small, paint.muted, layout.height - 18);
  }
}

static void tick(Screen *scr) {}

Screen *stops_screen(void) {
  s.base.draw = draw;
  s.base.on_button = on_button;
  s.base.on_back = NULL;
  s.base.tick = tick;
  s.base.set_error = set_error;
  return &s.base;
}

void stops_set_callbacks(void (*on_select)(const Stop *),
                         void (*on_toggle_fav)(const Stop *)) {
  s.on_select = on_select;
  s.on_toggle_fav = on_toggle_fav;
}

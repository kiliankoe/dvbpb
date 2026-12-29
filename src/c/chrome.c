#include "chrome.h"
#include <string.h>
#include "palette.h"

Layout layout;

static int16_t s_radius;
static int s_list_rows;

static int isqrt(int n) {
  if (n <= 0) return 0;
  int x = n, y = (x + 1) / 2;
  while (y < x) {
    x = y;
    y = (x + n / x) / 2;
  }
  return x;
}

void chrome_init(GRect bounds) {
  layout.width = bounds.size.w;
  layout.height = bounds.size.h;
  layout.round = bounds.size.w == bounds.size.h;
  layout.inset = 4;
  layout.header_height = layout.round ? 44 : 30;
  layout.row_height = 27;
  s_radius = layout.width / 2;
  s_list_rows = count_rows(layout.row_height);
}

int16_t circle_inset(int16_t y_top, int16_t y_bottom) {
  if (!layout.round) return 0;
  int a = y_top - s_radius, b = y_bottom - s_radius;
  if (a < 0) a = -a;
  if (b < 0) b = -b;
  int d = a > b ? a : b;
  if (d >= s_radius) return s_radius;
  return s_radius - isqrt(s_radius * s_radius - d * d) + 2;
}

// Narrowest row still worth drawing: a badge, a shortened destination and a
// countdown need roughly this much. An absolute figure rather than a fraction
// of the display, because those three have absolute widths — scaling it would
// cost gabbro its bottom row while still cutting chalk short.
#define MIN_ROW_WIDTH 110

int16_t row_inset(int16_t y, int16_t h) {
  if (y + h > layout.height) return -1;
  int16_t inset = layout.inset + circle_inset(y, y + h);
  if (layout.width - 2 * inset < MIN_ROW_WIDTH) return -1;
  return inset;
}

int count_rows(int16_t h) {
  int n = 0;
  int16_t y = layout.header_height + 2;
  while (row_inset(y, h) >= 0) {
    n++;
    y += h;
  }
  return n;
}

int list_rows(void) { return s_list_rows; }

int16_t list_bottom(int16_t h, int rows) {
  return layout.header_height + 2 + rows * h;
}

int16_t list_row_inset(int16_t y, int16_t h, int rows) {
  int16_t first = layout.header_height + 2;
  int16_t last = list_bottom(h, rows) - h;
  return row_inset(y < first ? first : y > last ? last : y, h);
}

void trim_list(GContext *ctx, int16_t h, int rows) {
  int16_t bottom = list_bottom(h, rows);
  fill(ctx, paint.bg, 0, 0, layout.width, layout.header_height + 2);
  fill(ctx, paint.bg, 0, bottom, layout.width, layout.height - bottom);
}

#ifdef PBL_TOUCH
int row_at(int16_t y, int16_t h, int first, int count, int per_screen) {
  int16_t top = layout.header_height + 2;
  if (y < top) return -1;
  int n = (y - top) / h;
  if (n >= per_screen) return -1;
  int i = first + n;
  return i < count ? i : -1;
}
#endif

time_t now_seconds(void) { return time(NULL); }

int eta_minutes(time_t when) {
  int secs = (int)(when - now_seconds());
  if (secs < 0) return 0;
  return secs / 60;
}

// beyond an hour, coarse hours read better than absurd minute counts
void time_text(char *dst, size_t cap, const DepTime *t) {
  int mins = eta_minutes(t->when);
  if (mins > 60) {
    snprintf(dst, cap, "%dh", mins / 60);
  } else {
    snprintf(dst, cap, "%d'", mins);
  }
}

void clock_text(char *dst, size_t cap, time_t when) {
  struct tm *t = localtime(&when);
  int h = t->tm_hour;
  if (!clock_is_24h_style()) {
    h = h % 12;
    if (h == 0) h = 12;
  }
  snprintf(dst, cap, "%d:%02d", h, t->tm_min);
}

void now_text(char *dst, size_t cap) { clock_text(dst, cap, now_seconds()); }

int text_width(const char *s, GFont font) {
  if (!s || !*s) return 0;
  return graphics_text_layout_get_content_size(
             s, font, GRect(0, 0, 2000, 200), GTextOverflowModeTrailingEllipsis,
             GTextAlignmentLeft)
      .w;
}

void draw_text_at(GContext *ctx, const char *s, GFont font, GColor color,
                  int16_t x, int16_t y) {
  if (!s || !*s) return;
  graphics_context_set_text_color(ctx, color);
  graphics_draw_text(ctx, s, font,
                     GRect(x, y + palette_dy(font), layout.width * 2, 64),
                     GTextOverflowModeTrailingEllipsis, GTextAlignmentLeft,
                     NULL);
}

void draw_centered(GContext *ctx, const char *s, GFont font, GColor color,
                   int16_t y) {
  draw_text_at(ctx, s, font, color, (layout.width - text_width(s, font)) / 2,
               y);
}

void fit_text(char *dst, size_t cap, const char *src, GFont font, int max_w) {
  // leave room for the ellipsis so truncation never runs out of buffer
  size_t room = cap > 4 ? cap - 4 : 1;
  strncpy(dst, src, room - 1);
  dst[room - 1] = '\0';
  if (text_width(dst, font) <= max_w) return;

  size_t len = strlen(dst);
  while (len > 0) {
    do {
      len--;
    } while (len > 0 && (dst[len] & 0xc0) == 0x80);  // back off a UTF-8 lead
    memcpy(dst + len, "…", 4);                       // 3 bytes plus NUL
    if (text_width(dst, font) <= max_w) return;
    dst[len] = '\0';
  }
}

void fill(GContext *ctx, GColor color, int16_t x, int16_t y, int16_t w,
          int16_t h) {
  if (w <= 0 || h <= 0) return;
  graphics_context_set_fill_color(ctx, color);
  graphics_fill_rect(ctx, GRect(x, y, w, h), 0, GCornerNone);
}

#define BELL_W 9

// drawn by hand, the fonts have no glyph for it
static void draw_bell(GContext *ctx, GColor color, int16_t x, int16_t y) {
  fill(ctx, color, x + 4, y, 1, 1);
  fill(ctx, color, x + 2, y + 1, 5, 2);
  fill(ctx, color, x + 1, y + 3, 7, 4);
  fill(ctx, color, x, y + 7, BELL_W, 2);
  fill(ctx, color, x + 3, y + 10, 3, 1);
}

void draw_header(GContext *ctx, const char *title, const char *right, GColor bg,
                 GColor fg, bool bell) {
  fill(ctx, bg, 0, 0, layout.width, layout.header_height);
  char buf[TRIP_NAME_CAP + 8];
  if (layout.round) {
    // the title band sits in the circle's top chord; the clock goes in the
    // bottom arc instead, so `right` has no place here
    int max_w = layout.width - 2 * circle_inset(layout.header_height - 24,
                                                layout.header_height - 2);
    fit_text(buf, sizeof(buf), title, paint.bold, max_w);
    draw_text_at(ctx, buf, paint.bold, fg,
                 (layout.width - text_width(buf, paint.bold)) / 2,
                 layout.header_height - 24);
    if (bell) draw_bell(ctx, fg, (layout.width - BELL_W) / 2, 7);
  } else {
    int max_w = layout.width - layout.inset * 2 - (right ? 44 : 0) -
                (bell ? BELL_W + 4 : 0);
    fit_text(buf, sizeof(buf), title, paint.bold, max_w);
    draw_text_at(ctx, buf, paint.bold, fg, layout.inset, 4);
    if (right) {
      draw_text_at(ctx, right, paint.small, fg,
                   layout.width - layout.inset - text_width(right, paint.small),
                   8);
    }
    if (bell) {
      int right_w = right ? text_width(right, paint.small) + 5 : 0;
      draw_bell(ctx, fg, layout.width - layout.inset - right_w - BELL_W, 10);
    }
  }
}

#define PILL_LINE_H 20

GRect draw_pill(GContext *ctx, const char *text, bool bell) {
  char first[48];
  strncpy(first, text, sizeof(first) - 1);
  first[sizeof(first) - 1] = '\0';
  char *second = strchr(first, '\n');
  if (second) *second++ = '\0';

  int bell_w = bell ? BELL_W + 6 : 0;
  int first_w = bell_w + text_width(first, paint.bold);
  int second_w = text_width(second, paint.bold);
  int w = first_w > second_w ? first_w : second_w;
  int16_t h = second ? 24 + PILL_LINE_H : 24;
  // clear of the clock in the bottom arc on round screens
  int16_t y = layout.height - (layout.round ? 24 : 8) - h;
  int16_t x = (layout.width - w - 20) / 2;
  // outlined, or it would blend into the white boarding band on b/w watches
  fill(ctx, paint.bg, x - 2, y - 2, w + 24, h + 4);
  fill(ctx, paint.fg, x, y, w + 20, h);
  if (bell) draw_bell(ctx, paint.bg, x + 10, y + 6);
  draw_text_at(ctx, first, paint.bold, paint.bg,
               (layout.width - first_w) / 2 + bell_w, y + 2);
  draw_text_at(ctx, second, paint.bold, paint.bg,
               (layout.width - second_w) / 2, y + 2 + PILL_LINE_H);
  return GRect(x - 2, y - 2, w + 24, h + 4);
}

#define OCC_BAR_W 4
#define OCC_BAR_GAP 2
// indexed by level, evenly spaced so neighbouring levels stay apart at 1x;
// unknown keeps a stub so a gap never reads as "empty"
static const int8_t OCC_BAR_H[] = {2, 5, 8, 11};

int occupancy_width(int count) {
  return count * (OCC_BAR_W + OCC_BAR_GAP) - OCC_BAR_GAP;
}

bool occupancy_levels(const DepTime *times, int count, uint8_t *out) {
  bool known = false;
  for (int i = 0; i < count; i++) {
    out[i] = times[i].cancelled ? 0 : times[i].occupancy;
    if (out[i]) known = true;
  }
  return known;
}

void draw_occupancy(GContext *ctx, const uint8_t *levels, int count, int16_t x,
                    int16_t y, GColor on, GColor off) {
  for (int i = 0; i < count; i++) {
    int h = OCC_BAR_H[levels[i] & OCC_MASK];
    fill(ctx, levels[i] ? on : off, x, y + OCC_H - h, OCC_BAR_W, h);
    x += OCC_BAR_W + OCC_BAR_GAP;
  }
}

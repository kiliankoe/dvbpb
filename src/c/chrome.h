#pragma once
#include <pebble.h>
#include "dvb.h"

typedef struct {
  int16_t width, height;
  bool round;
  int16_t inset;
  int16_t header_height;
  int16_t row_height;
} Layout;

extern Layout layout;

void chrome_init(GRect bounds);

// Extra horizontal inset so content between y_top..y_bottom stays inside the
// circle (plus a small margin). Zero on rectangular screens.
int16_t circle_inset(int16_t y_top, int16_t y_bottom);

// Rows top out where the circle gets too narrow; returns the usable inset or
// -1 when the row no longer fits.
int16_t row_inset(int16_t y, int16_t h);

// Rows that actually draw at pitch h: on round screens the bottom arc cuts
// the list short of the naive area/height estimate, and scroll maths must
// agree with what's drawn.
int count_rows(int16_t h);
int list_rows(void);

// For lists scrolled by the pixel, which draw a cut-off row at either end:
// those keep the inset of the full row next to them, and trim_list then blanks
// what sticks out of the `rows` visible ones. Draw the header after it.
int16_t list_bottom(int16_t h, int rows);
int16_t list_row_inset(int16_t y, int16_t h, int rows);
void trim_list(GContext *ctx, int16_t h, int rows);

#ifdef PBL_TOUCH
// Which row a finger landed on: index into a list of `count` rows of height h
// whose first drawn row is `first`, or -1 where no row is there — above the
// top row, past the end, or beyond the `per_screen` rows that fit.
int row_at(int16_t y, int16_t h, int first, int count, int per_screen);
#endif

time_t now_seconds(void);
int eta_minutes(time_t when);

// Departures far enough out read better as wall-clock time than "35'".
#define CLOCK_AFTER_MINUTES 30

void time_text(char *dst, size_t cap, const DepTime *t);
void clock_text(char *dst, size_t cap, time_t when);
void now_text(char *dst, size_t cap);

int text_width(const char *s, GFont font);
void draw_text_at(GContext *ctx, const char *s, GFont font, GColor color,
                  int16_t x, int16_t y);
void draw_centered(GContext *ctx, const char *s, GFont font, GColor color,
                   int16_t y);
// Trim text with an ellipsis until it fits max_w. dst needs room for the
// ellipsis on top of the source, so size it a few bytes larger.
void fit_text(char *dst, size_t cap, const char *src, GFont font, int max_w);

void fill(GContext *ctx, GColor color, int16_t x, int16_t y, int16_t w,
          int16_t h);

// `bell` marks a departure with a reminder.
void draw_header(GContext *ctx, const char *title, const char *right,
                 GColor bg, GColor fg, bool bell);

// Label floating over the bottom of a screen, a newline starts a second line.
// Returns the area it covers.
GRect draw_pill(GContext *ctx, const char *text, bool bell);

// Occupancy strip: one bottom-aligned bar per departure of a group, taller
// the fuller the vehicle, so its shape answers whether waiting pays. Drawn by
// hand, the fonts have no glyph for it.
#define OCC_H 11
int occupancy_width(int count);
// Levels for a group's departures, cancelled trips counting as unknown;
// false when the whole group is unknown, so callers can skip the strip.
bool occupancy_levels(const DepTime *times, int count, uint8_t *out);
void draw_occupancy(GContext *ctx, const uint8_t *levels, int count,
                    int16_t x, int16_t y, GColor on, GColor off);

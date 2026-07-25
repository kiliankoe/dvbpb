#include "palette.h"

Palette paint;

// Leading each font puts above its glyphs inside a layout box, measured
// against the system fonts. Subtracting it makes a caller's y the visual top
// of the text, which is what all the screen layout maths assumes.
static const int8_t DY[] = {-3, -4, -4, -5, -6, -9};
static GFont dy_fonts[6];

void palette_init(void) {
  paint.small = fonts_get_system_font(FONT_KEY_GOTHIC_14);
  paint.regular = fonts_get_system_font(FONT_KEY_GOTHIC_18);
  paint.bold = fonts_get_system_font(FONT_KEY_GOTHIC_18_BOLD);
  paint.big = fonts_get_system_font(FONT_KEY_GOTHIC_24_BOLD);
  paint.huge = fonts_get_system_font(FONT_KEY_GOTHIC_28_BOLD);
  paint.focus = fonts_get_system_font(FONT_KEY_BITHAM_42_BOLD);

  dy_fonts[0] = paint.small;
  dy_fonts[1] = paint.regular;
  dy_fonts[2] = paint.bold;
  dy_fonts[3] = paint.big;
  dy_fonts[4] = paint.huge;
  dy_fonts[5] = paint.focus;

  paint.bg = GColorBlack;
  paint.fg = GColorWhite;
#ifdef PBL_COLOR
  paint.muted = GColorFromRGB(170, 170, 170);
  paint.delay = GColorFromRGB(255, 170, 0);
  paint.cancelled = GColorFromRGB(255, 0, 0);
  paint.badge_text = GColorWhite;

  static const uint8_t MOT_RGB[MOT_COUNT][3] = {
      {85, 85, 85},  {170, 0, 0},   {0, 85, 170},   {0, 85, 170},
      {0, 170, 85},  {0, 85, 0},    {170, 85, 0},   {0, 170, 170},
      {170, 85, 170}, {85, 0, 170},
  };
  for (int i = 0; i < MOT_COUNT; i++) {
    paint.mot[i] = GColorFromRGB(MOT_RGB[i][0], MOT_RGB[i][1], MOT_RGB[i][2]);
  }
#else
  // One bit per pixel: every accent collapses to white, so the shapes carry
  // the meaning instead. Badges invert (black line number on a white chip),
  // cancelled departures keep their strikethrough, and the trip string
  // switches to a dashed stroke for the stretch the vehicle hasn't reached.
  paint.muted = GColorWhite;
  paint.delay = GColorWhite;
  paint.cancelled = GColorWhite;
  paint.badge_text = GColorBlack;
  for (int i = 0; i < MOT_COUNT; i++) paint.mot[i] = GColorWhite;
#endif
}

int8_t palette_dy(GFont font) {
  for (unsigned i = 0; i < ARRAY_LENGTH(dy_fonts); i++) {
    if (dy_fonts[i] == font) return DY[i];
  }
  return -4;
}

GColor palette_mot(uint8_t mot) {
  return paint.mot[mot < MOT_COUNT ? mot : 0];
}

GColor palette_mark(GColor color, bool selected) {
#ifdef PBL_COLOR
  (void)selected;
  return color;
#else
  (void)color;
  return selected ? paint.bg : paint.fg;
#endif
}

GColor palette_badge_fg(bool selected) {
#ifdef PBL_COLOR
  (void)selected;
  return paint.badge_text;
#else
  return selected ? paint.fg : paint.bg;
#endif
}

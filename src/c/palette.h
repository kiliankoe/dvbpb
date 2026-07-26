#pragma once
#include <pebble.h>

#define MOT_COUNT 10

typedef struct {
  // Bitham is the only jumbo font with letters (the focus countdown shows
  // "1h" beyond an hour), the numeric Leco cuts have none.
  GFont focus;
  GFont huge;
  GFont big;
  GFont bold;
  GFont regular;
  GFont small;

  GColor bg;
  GColor fg;
  GColor muted;
  GColor delay;
  GColor cancelled;
  GColor badge_text;
  // indexed by protocol Mot code: unknown, Tram, CityBus, IntercityBus,
  // SuburbanRailway, Train, Cableway, Ferry, HailedSharedTaxi, PlusBus
  GColor mot[MOT_COUNT];
} Palette;

extern Palette paint;

void palette_init(void);

// Vertical nudge that lines a font's glyphs up with the y a caller means as
// the top of the text. Pebble insets glyphs inside the layout box by the
// font's leading, and each cut leads differently.
int8_t palette_dy(GFont font);

GColor palette_mot(uint8_t mot);

// A filled mark — badge chip, favourite diamond, occupancy stub — keeps its
// color when the cursor inverts the row underneath it, so it stays readable.
// One bit per pixel has no color to keep, so there the mark flips with the row
// instead and stays visible in either polarity. palette_badge_fg is the text
// that sits on such a mark.
GColor palette_mark(GColor color, bool selected);
GColor palette_badge_fg(bool selected);

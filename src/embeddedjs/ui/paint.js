// Colors stick to the watch's 64-color palette (0/85/170/255 per channel).
// Fonts and colors are shared across all screens.

// Badge colors indexed by protocol Mot code: unknown, Tram, CityBus,
// IntercityBus, SuburbanRailway, Train, Cableway, Ferry, HailedSharedTaxi,
// PlusBus.
const MOT_RGB = [
  [85, 85, 85],
  [170, 0, 0],
  [0, 85, 170],
  [0, 85, 170],
  [0, 170, 85],
  [0, 85, 0],
  [170, 85, 0],
  [0, 170, 170],
  [170, 85, 170],
  [85, 0, 170],
];

export default function createPaint(render) {
  return {
    render,
    // Bitham is the only jumbo font with letters (the focus countdown
    // shows "1h" beyond an hour), the numeric Leco cuts have none
    fontFocus: new render.Font("Bitham-Bold", 42),
    fontHuge: new render.Font("Gothic-Bold", 28),
    fontBig: new render.Font("Gothic-Bold", 24),
    fontBold: new render.Font("Gothic-Bold", 18),
    font: new render.Font("Gothic-Regular", 18),
    fontSmall: new render.Font("Gothic-Regular", 14),
    c: {
      bg: render.makeColor(0, 0, 0),
      fg: render.makeColor(255, 255, 255),
      muted: render.makeColor(170, 170, 170),
      delay: render.makeColor(255, 170, 0),
      cancelled: render.makeColor(255, 0, 0),
      badgeText: render.makeColor(255, 255, 255),
    },
    motColors: MOT_RGB.map((rgb) => render.makeColor(...rgb)),
  };
}

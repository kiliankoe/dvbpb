// Shared layout metrics and drawing helpers. Kept in one module — the default
// XS machine is tiny and per-screen copies of these were enough to exhaust it.

import S from "strings";

const round = screen.width === screen.height;
const radius = screen.width >> 1;

export const layout = {
  width: screen.width,
  height: screen.height,
  round,
  inset: 4,
  headerHeight: round ? 44 : 30,
  rowHeight: 27,
  badgeWidth: 38,
};

// Extra horizontal inset so content between yTop..yBottom stays inside the
// circle (plus a small margin). Zero on rectangular screens.
export function circleInset(yTop, yBottom) {
  if (!round) return 0;
  const d = Math.max(Math.abs(yTop - radius), Math.abs(yBottom - radius));
  if (d >= radius) return radius;
  return radius - Math.floor(Math.sqrt(radius * radius - d * d)) + 2;
}

export function nowSeconds() {
  return Math.floor(Date.now() / 1000);
}

export function etaMinutes(when) {
  return Math.max(0, Math.floor((when - nowSeconds()) / 60));
}

// beyond an hour, coarse hours read better than absurd minute counts
export function timeText(t) {
  const mins = etaMinutes(t.when);
  if (mins > 60) return Math.floor(mins / 60) + "h";
  return mins + "'";
}

// Departures far enough out read better as wall-clock time than "35'".
export const CLOCK_AFTER_MINUTES = 30;

export function clockText(when) {
  const d = new Date(when * 1000);
  let h = d.getHours();
  const m = d.getMinutes();
  if (watch.hour12) h = h % 12 || 12;
  return h + ":" + (m < 10 ? "0" : "") + m;
}

export function ageText(received) {
  const secs = Math.floor((Date.now() - received) / 1000);
  if (secs < 5) return S.now;
  if (secs < 60) return secs + "s";
  return Math.floor(secs / 60) + "m";
}

// Trim text with an ellipsis until it fits maxWidth.
export function fitText(render, text, font, maxWidth) {
  if (render.getTextWidth(text, font) <= maxWidth) return text;
  let t = text;
  while (t.length > 1 && render.getTextWidth(t + "…", font) > maxWidth) {
    t = t.slice(0, -1);
  }
  return t + "…";
}

export function drawHeader(paint, title, right, bg, fg) {
  const r = paint.render;
  bg = bg ?? paint.c.fg;
  fg = fg ?? paint.c.bg;
  r.fillRectangle(bg, 0, 0, layout.width, layout.headerHeight);
  if (layout.round) {
    // the title band sits in the circle's top chord
    const maxW =
      layout.width -
      2 * circleInset(layout.headerHeight - 24, layout.headerHeight - 2);
    const t = fitText(r, title, paint.fontBold, maxW);
    const w = r.getTextWidth(t, paint.fontBold);
    r.drawText(
      t,
      paint.fontBold,
      fg,
      (layout.width - w) >> 1,
      layout.headerHeight - 24,
    );
  } else {
    const maxW = layout.width - layout.inset * 2 - (right ? 44 : 0);
    r.drawText(
      fitText(r, title, paint.fontBold, maxW),
      paint.fontBold,
      fg,
      layout.inset,
      4,
    );
    if (right) {
      const w = r.getTextWidth(right, paint.fontSmall);
      r.drawText(
        right,
        paint.fontSmall,
        fg,
        layout.width - layout.inset - w,
        8,
      );
    }
  }
}

// Occupancy strip: one bottom-aligned bar per departure of a group, taller
// the fuller the vehicle, so its shape answers whether waiting pays. Drawn
// by hand, the fonts have no glyph for it.
export const OCC_H = 11;
const OCC_BAR_W = 4;
const OCC_BAR_GAP = 2;
// indexed by level, evenly spaced so neighbouring levels stay apart at 1x;
// unknown keeps a stub so a gap never reads as "empty"
const OCC_BAR_H = [2, 5, 8, 11];

export function occupancyWidth(count) {
  return count * (OCC_BAR_W + OCC_BAR_GAP) - OCC_BAR_GAP;
}

// Levels for a group's departures, cancelled trips counting as unknown;
// null when the whole group is unknown, so callers can skip the strip.
export function occupancyLevels(times) {
  let known = false;
  const levels = times.map((t) => {
    const level = t.cancelled ? 0 : t.occupancy;
    if (level) known = true;
    return level;
  });
  return known ? levels : null;
}

export function drawOccupancy(render, levels, x, y, on, off) {
  for (const level of levels) {
    const h = OCC_BAR_H[level];
    render.fillRectangle(level ? on : off, x, y + OCC_H - h, OCC_BAR_W, h);
    x += OCC_BAR_W + OCC_BAR_GAP;
  }
}

export function drawCentered(paint, text, font, color, y) {
  const r = paint.render;
  const w = r.getTextWidth(text, font);
  r.drawText(text, font, color, (layout.width - w) >> 1, y);
}

// Rows top out where the circle gets too narrow; returns the usable inset or
// -1 when the row no longer fits.
export function rowInset(y, h = layout.rowHeight) {
  if (y + h > layout.height) return -1;
  const inset = layout.inset + circleInset(y, y + h);
  if (layout.width - 2 * inset < 130) return -1;
  return inset;
}

// Rows that actually draw at pitch h: on round screens the bottom arc cuts
// the list short of the naive area/height estimate, and scroll math must
// agree with what's drawn.
export function countRows(h = layout.rowHeight) {
  let n = 0;
  let y = layout.headerHeight + 2;
  while (rowInset(y, h) >= 0) {
    n++;
    y += h;
  }
  return n;
}

const LIST_ROWS = countRows();

export function listRows() {
  return LIST_ROWS;
}

import {
  OCC_H,
  ageText,
  countRows,
  drawCentered,
  drawOccupancy,
  fitText,
  layout,
  occupancyLevels,
  occupancyWidth,
  rowInset,
  timeText,
} from "chrome";
import S from "strings";
import { groupItemKey, groupSelected, parseRow } from "transport";

// A colored badge box with the line number, the direction and its later
// departures stacked beside it, and the next countdown large on the right.
const ROW_H = 46;
const PAD = 6;
const BADGE_H = ROW_H - 2 * PAD;
const BADGE_MAX = 60;

function drawRow(scr, row, y, inset, selected) {
  const p = scr.p;
  const r = p.render;
  const t0 = row.times[0];
  const cancelled = t0 ? t0.cancelled : row.times.every((t) => t.cancelled);
  const badgeBg = cancelled
    ? p.c.muted
    : p.motColors[row.mot] || p.motColors[0];

  if (selected) r.fillRectangle(p.c.fg, 0, y, layout.width, ROW_H);

  // badge: colored band running to the leading edge (the visible part starts
  // at the circle's inset on round), line number centered; keeps its color
  // when the cursor inverts the row so it stays readable
  const line = fitText(r, row.line, p.fontBig, BADGE_MAX - 8);
  const lineW = r.getTextWidth(line, p.fontBig);
  const badgeW = Math.min(BADGE_MAX, Math.max(BADGE_H, lineW + 12));
  r.fillRectangle(badgeBg, 0, y + PAD, inset + badgeW, BADGE_H);
  r.drawText(
    line,
    p.fontBig,
    p.c.badgeText,
    inset + ((badgeW - lineW) >> 1),
    y + PAD + ((BADGE_H - 26) >> 1),
  );

  // next countdown, large and right-aligned: amber when delayed, gray and
  // struck when cancelled, otherwise white (inverted under the cursor)
  const next = t0 ? timeText(t0) : "";
  const nextW = r.getTextWidth(next, p.fontHuge);
  const nextX = layout.width - inset - nextW;
  const nextColor = selected
    ? p.c.bg
    : cancelled
      ? p.c.muted
      : t0?.delayed
        ? p.c.delay
        : p.c.fg;
  const nextY = y + ((ROW_H - 30) >> 1);
  r.drawText(next, p.fontHuge, nextColor, nextX, nextY);
  if (cancelled)
    r.fillRectangle(nextColor, nextX - 1, nextY + 15, nextW + 2, 2);

  // direction plus its later departures, filling the gap between badge and
  // countdown; the second line drops away when there's nothing after next
  const textX = inset + badgeW + 8;
  const textMax = nextX - 8 - textX;
  const later = row.times.slice(1).map(timeText).join(" · ");
  const dirFg = selected ? p.c.bg : cancelled ? p.c.muted : p.c.fg;
  const dirY = later ? y + 5 : y + ((ROW_H - 24) >> 1);
  const dir = fitText(r, row.direction, p.fontBold, textMax);
  r.drawText(dir, p.fontBold, dirFg, textX, dirY);
  if (later) {
    r.drawText(
      fitText(r, later, p.fontSmall, textMax),
      p.fontSmall,
      selected ? p.c.bg : p.c.muted,
      textX,
      y + 26,
    );
  }

  // occupancy strip, one bar per departure in the same order as the times
  // below, tucked in after the direction when the text column has room to
  // spare; a truncated direction never leaves any, so the strip stays away
  const occ = occupancyLevels(row.times);
  const occX = textX + r.getTextWidth(dir, p.fontBold) + 6;
  if (occ && occX + occupancyWidth(occ.length) <= textX + textMax) {
    // centered on the 18px direction font, gray for the unknown stubs in
    // both polarities: muted reads on the black board and on the cursor bar
    drawOccupancy(r, occ, occX, dirY + ((18 - OCC_H) >> 1), dirFg, p.c.muted);
  }
}

const PER_SCREEN = countRows(ROW_H);

export default {
  id: "grouped",
  name: S.grouped,
  rows: (scr) => scr.board.rows.length,
  perScreen: () => PER_SCREEN,
  itemKey: groupItemKey,
  selected: groupSelected,
  drawBoard(scr) {
    let y = layout.headerHeight + 2;
    for (let i = scr.scroll; i < scr.board.rows.length; i++) {
      const inset = rowInset(y, ROW_H);
      if (inset < 0) break;
      const row = scr.board.rows[i];
      if (row) drawRow(scr, parseRow(row), y, inset, i === scr.cursor);
      y += ROW_H;
    }
    if (layout.round && scr.board.received && scr.picking < 0) {
      // age indicator in the bottom arc, where rows no longer fit
      drawCentered(
        scr.p,
        ageText(scr.board.received),
        scr.p.fontSmall,
        scr.p.c.muted,
        layout.height - 18,
      );
    }
  },
};

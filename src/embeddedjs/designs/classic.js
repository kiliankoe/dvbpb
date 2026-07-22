import {
  ageText,
  countRows,
  drawCentered,
  fitText,
  layout,
  rowInset,
  timeText,
} from "chrome";
import S from "strings";
import { parseRow } from "transport";

// One departure per line, no grouping: badge chip, direction, minutes.
const ROW_H = 27;
const CHIP_PAD = 2;

// Flattened, time-sorted view of the grouped wire rows, memoized on the
// board so scrolling doesn't reparse; the board object is replaced on
// every refresh, which drops the cache with it.
function entries(scr) {
  const b = scr.board;
  if (!b.flat) {
    const list = [];
    for (const raw of b.rows) {
      const g = parseRow(raw);
      for (const t of g.times) {
        list.push({
          line: g.line,
          direction: g.direction,
          mot: g.mot,
          when: t.when,
          delayed: t.delayed,
          cancelled: t.cancelled,
        });
      }
    }
    list.sort((a, b2) => a.when - b2.when);
    b.flat = list;
  }
  return b.flat;
}

const PER_SCREEN = countRows(ROW_H);

export default {
  id: "classic",
  name: S.classic,
  rows: (scr) => entries(scr).length,
  perScreen: () => PER_SCREEN,
  itemKey(scr, i) {
    const e = entries(scr)[i];
    return e.line + "\0" + e.direction + "\0" + e.when;
  },
  selected(scr) {
    const e = entries(scr)[scr.cursor];
    return e
      ? { line: e.line, direction: e.direction, mot: e.mot, when: e.when }
      : null;
  },
  drawBoard(scr) {
    const p = scr.p;
    const r = p.render;
    const list = entries(scr);

    // uniform badge column sized to the widest line on the board, capped
    // so train identifiers can't eat the direction
    let colW = 0;
    for (const e of list)
      colW = Math.max(colW, r.getTextWidth(e.line, p.fontBold));
    colW = Math.min(colW, 56);

    let y = layout.headerHeight + 2;
    for (let i = scr.scroll; i < list.length; i++) {
      const inset = rowInset(y, ROW_H);
      if (inset < 0) break;
      const e = list[i];
      const selected = i === scr.cursor;
      // the chip runs to the display edge; on round screens the visible
      // part starts at the circle, so only the text needs the inset
      const badgeEnd = inset + colW + 10;
      if (selected) r.fillRectangle(p.c.fg, 0, y, layout.width, ROW_H);
      // the chip keeps its colors when selected, so the line stays readable
      const chipBg = e.cancelled
        ? p.c.muted
        : p.motColors[e.mot] || p.motColors[0];
      r.fillRectangle(chipBg, 0, y + CHIP_PAD, badgeEnd, ROW_H - 2 * CHIP_PAD);
      const line = fitText(r, e.line, p.fontBold, colW + 4);
      const lw = r.getTextWidth(line, p.fontBold);
      r.drawText(
        line,
        p.fontBold,
        p.c.badgeText,
        inset + Math.max(0, (colW - lw) >> 1),
        y + 4,
      );

      const time = timeText(e);
      const tw = r.getTextWidth(time, p.fontBold);
      const tx = layout.width - inset - tw;
      // amber only on the very next departure, like the grouped board
      const timeColor = selected
        ? p.c.bg
        : e.cancelled
          ? p.c.muted
          : i === 0 && e.delayed
            ? p.c.delay
            : p.c.fg;
      r.drawText(time, p.fontBold, timeColor, tx, y + 4);
      if (e.cancelled) r.fillRectangle(timeColor, tx - 1, y + 13, tw + 2, 2);

      const dirFont = selected ? p.fontBold : p.font;
      const dir = fitText(r, e.direction, dirFont, tx - 6 - (badgeEnd + 8));
      r.drawText(
        dir,
        dirFont,
        selected ? p.c.bg : e.cancelled ? p.c.muted : p.c.fg,
        badgeEnd + 8,
        y + 4,
      );
      y += ROW_H;
    }
    if (layout.round && scr.board.received && scr.picking < 0) {
      // age indicator in the bottom arc, where rows no longer fit
      drawCentered(
        p,
        ageText(scr.board.received),
        p.fontSmall,
        p.c.muted,
        layout.height - 18,
      );
    }
  },
};

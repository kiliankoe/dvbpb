import {
  ageText,
  circleInset,
  countRows,
  drawCentered,
  fitText,
  layout,
  rowInset,
  timeText,
} from "chrome";
import S from "strings";
import { parseRow, rowKey } from "transport";

// Two text lines per grouped row: a colored band with line number and
// direction, the departure minutes below it.
const ROW_H = 48;

function drawRow(scr, row, y, selected) {
  const p = scr.p;
  const r = p.render;
  const bg =
    row.times.every((t) => t.cancelled) && row.times.length
      ? p.c.muted
      : p.motColors[row.mot] || p.motColors[0];

  // top line: full-width band with line number and direction; the
  // cursor inverts it to white-on-black. Each text line computes its
  // own circle inset — the whole-row inset would indent the band by
  // the row's deepest edge and push lower rows' labels toward the
  // middle on round screens.
  const bandH = 22;
  const bandBg = selected ? p.c.fg : bg;
  const bandFg = selected ? p.c.bg : p.c.badgeText;
  const bandInset = layout.inset + circleInset(y, y + bandH);
  r.fillRectangle(bandBg, 0, y, layout.width, bandH);
  r.drawText(row.line, p.fontBold, bandFg, bandInset + 2, y + 1);
  const lineW = r.getTextWidth(row.line, p.fontBold);
  const dir = fitText(
    r,
    row.direction,
    p.font,
    layout.width - 2 * bandInset - lineW - 12,
  );
  r.drawText(dir, p.font, bandFg, bandInset + lineW + 10, y + 1);

  // second line: departure times on the dark background — the next one
  // large and white (amber when delayed), the later ones smaller and
  // muted even when delayed, so only the imminent delay draws focus.
  // Cancelled times go gray and struck through. Drop from the end if
  // they run out of width.
  const segs = row.times.map((t, i) => ({
    text: timeText(t),
    font: i === 0 ? p.fontBig : p.fontBold,
    strike: t.cancelled,
    color: t.cancelled
      ? p.c.muted
      : i === 0
        ? t.delayed
          ? p.c.delay
          : p.c.fg
        : p.c.muted,
  }));
  const inset = layout.inset + circleInset(y + bandH, y + ROW_H);
  const wBare = segs.map((s) => r.getTextWidth(s.text, s.font));
  const wFull = segs.map((s) => r.getTextWidth(s.text + ",", s.font));
  const maxTimes = layout.width - 2 * inset - 4;
  let count = segs.length;
  const total = (n) => {
    let w = wBare[n - 1];
    for (let i = 0; i < n - 1; i++) w += wFull[i] + 4;
    return w;
  };
  while (count > 1 && total(count) > maxTimes) count--;
  // aligned on the trailing edge
  let x = layout.width - inset - total(count);
  const ty = y + bandH;
  for (let i = 0; i < count; i++) {
    const s = segs[i];
    // smaller entries sit lower so the baselines roughly align
    const sy = i === 0 ? ty : ty + 5;
    r.drawText(s.text, s.font, s.color, x, sy);
    // no native strikethrough — a thin line through the digits
    if (s.strike)
      r.fillRectangle(s.color, x - 1, sy + (i === 0 ? 12 : 9), wBare[i] + 2, 2);
    // the comma is a separator, not part of the time, so it stays muted
    if (i < count - 1) r.drawText(",", s.font, p.c.muted, x + wBare[i], sy);
    x += wFull[i] + 4;
  }
}

const PER_SCREEN = countRows(ROW_H);

export default {
  id: "grouped",
  name: S.grouped,
  rows: (scr) => scr.board.rows.length,
  perScreen: () => PER_SCREEN,
  itemKey: (scr, i) => rowKey(scr.board.rows[i]),
  // selecting a group means following its very next trip; cancelled ones
  // have no vehicle to follow
  selected(scr) {
    const raw = scr.board.rows[scr.cursor];
    if (!raw) return null;
    const row = parseRow(raw);
    const t = row.times.find((t) => !t.cancelled) || row.times[0];
    return t
      ? { line: row.line, direction: row.direction, mot: row.mot, when: t.when }
      : null;
  },
  drawBoard(scr) {
    let y = layout.headerHeight + 2;
    for (let i = scr.scroll; i < scr.board.rows.length; i++) {
      if (rowInset(y, ROW_H) < 0) break;
      const row = scr.board.rows[i];
      if (row) drawRow(scr, parseRow(row), y, i === scr.cursor);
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

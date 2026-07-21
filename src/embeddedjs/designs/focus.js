import {
  circleInset,
  drawCentered,
  etaMinutes,
  fitText,
  layout,
  timeText,
} from "chrome";
import S from "strings";
import { groupItemKey, groupSelected, parseRow } from "transport";

// One departure filling the screen: big badge and countdown, direction,
// the group's later times, and the next group teased at the bottom.

// the Gothic fonts have no ▼, so the scroll hint triangle is drawn by hand
function drawTriangle(r, color, cx, cy) {
  r.fillRectangle(color, cx - 4, cy, 9, 2);
  r.fillRectangle(color, cx - 2, cy + 2, 5, 2);
  r.fillRectangle(color, cx, cy + 4, 1, 2);
}

// no person glyph in the fonts either: head and torso, 5×10
function drawPerson(r, color, x, y) {
  r.fillRectangle(color, x + 1, y, 3, 3);
  r.fillRectangle(color, x, y + 4, 5, 6);
}

export default {
  id: "focus",
  name: S.focus,
  rows: (scr) => scr.board.rows.length,
  perScreen: () => 1,
  itemKey: groupItemKey,
  selected: groupSelected,
  drawBoard(scr) {
    const p = scr.p;
    const r = p.render;
    const raw = scr.board.rows[scr.cursor];
    if (!raw) return;
    const row = parseRow(raw);
    const t0 = row.times[0];

    const hintY = layout.height - (layout.round ? 34 : 24);
    const top = layout.headerHeight;
    // badge block + direction + later times is ~136px tall; center it
    let y = top + Math.max(6, (hintY - top - 136) >> 1);

    const mins = t0 ? etaMinutes(t0.when) : 0;
    const num = mins > 60 ? Math.floor(mins / 60) + "h" : String(mins);
    const suffix = mins > 60 ? null : "min";
    const badgeH = 56;
    const lw = r.getTextWidth(row.line, p.fontBig);
    const badgeW = Math.max(badgeH, lw + 16);
    const numW = r.getTextWidth(num, p.fontFocus);
    const sufW = suffix ? r.getTextWidth(suffix, p.fontBold) : 0;
    const total = badgeW + 12 + numW + (suffix ? 4 + sufW : 0);
    const x = (layout.width - total) >> 1;

    const badgeBg = t0?.cancelled
      ? p.c.muted
      : p.motColors[row.mot] || p.motColors[0];
    r.fillRectangle(badgeBg, x, y, badgeW, badgeH);
    r.drawText(
      row.line,
      p.fontBig,
      p.c.badgeText,
      x + ((badgeW - lw) >> 1),
      y + ((badgeH - 30) >> 1),
    );

    const numX = x + badgeW + 12;
    const numColor = t0?.cancelled
      ? p.c.muted
      : t0?.delayed
        ? p.c.delay
        : p.c.fg;
    r.drawText(num, p.fontFocus, numColor, numX, y + ((badgeH - 46) >> 1));
    if (t0?.cancelled)
      r.fillRectangle(numColor, numX - 2, y + (badgeH >> 1) - 1, numW + 4, 3);
    // the unit hugs the number's baseline
    if (suffix)
      r.drawText(
        suffix,
        p.fontBold,
        numColor,
        numX + numW + 4,
        y + badgeH - 26,
      );
    y += badgeH + 12;

    const dirMax = layout.width - 2 * (layout.inset + circleInset(y, y + 28));
    drawCentered(
      p,
      fitText(r, row.direction, p.fontBig, dirMax),
      p.fontBig,
      p.c.fg,
      y,
    );
    y += 36;

    // occupancy gauge right under the direction — it describes the imminent
    // vehicle, unlike the later times below; unknown (0) leaves the space
    // empty
    const occ = t0 && !t0.cancelled ? t0.occupancy : 0;
    if (occ) {
      let ox = (layout.width - 21) >> 1;
      for (let i = 0; i < 3; i++) {
        drawPerson(r, i < occ ? p.c.fg : p.c.muted, ox, y);
        ox += 8;
      }
      y += 18;
    }

    // the group's later departures, dot-separated, struck when cancelled
    const later = row.times.slice(1, 4);
    if (later.length) {
      const sep = " · ";
      const sepW = r.getTextWidth(sep, p.fontBold);
      const texts = later.map(timeText);
      let w = 0;
      texts.forEach((s, i) => {
        w += r.getTextWidth(s, p.fontBold) + (i ? sepW : 0);
      });
      let tx = (layout.width - w) >> 1;
      later.forEach((t, i) => {
        if (i) {
          r.drawText(sep, p.fontBold, p.c.muted, tx, y);
          tx += sepW;
        }
        const sw = r.getTextWidth(texts[i], p.fontBold);
        r.drawText(texts[i], p.fontBold, p.c.muted, tx, y);
        if (t.cancelled) r.fillRectangle(p.c.muted, tx - 1, y + 9, sw + 2, 2);
        tx += sw;
      });
    }

    // scroll hint: the next group teased at the bottom; the picker pill
    // takes that spot while previewing
    if (scr.picking >= 0) return;
    const nextRaw = scr.board.rows[scr.cursor + 1];
    if (nextRaw) {
      const n = parseRow(nextRaw);
      const nt = n.times[0] ? "  " + timeText(n.times[0]) : "";
      const maxW =
        layout.width - 2 * (layout.inset + circleInset(hintY, hintY + 16)) - 14;
      const text =
        fitText(
          r,
          n.line + "  " + n.direction,
          p.fontSmall,
          maxW - r.getTextWidth(nt, p.fontSmall),
        ) + nt;
      const w = r.getTextWidth(text, p.fontSmall);
      const x0 = (layout.width - w - 14) >> 1;
      drawTriangle(r, p.c.muted, x0 + 4, hintY + 5);
      r.drawText(text, p.fontSmall, p.c.muted, x0 + 14, hintY);
    }
  },
};

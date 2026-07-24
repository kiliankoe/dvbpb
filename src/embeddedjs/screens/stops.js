import {
  drawCentered,
  drawHeader,
  layout,
  listRows,
  nowText,
  rowInset,
} from "chrome";
import S from "strings";

function distText(metres) {
  if (metres < 1000) return metres + "m";
  return (metres / 1000).toFixed(1) + "km";
}

// the system fonts have no star glyph, so favourites get a small diamond
function drawFavMark(r, color, x, cy) {
  for (let i = 0; i < 7; i++) {
    const w = 7 - Math.abs(3 - i) * 2;
    r.fillRectangle(color, x + ((7 - w) >> 1), cy - 3 + i, w, 1);
  }
}

export default class StopsScreen {
  constructor(paint, onSelect, onToggleFav) {
    this.p = paint;
    this.onSelect = onSelect;
    this.onToggleFav = onToggleFav;
    this.visible = false;
    this.stops = null;
    this.total = null;
    this.error = null;
    this.cursor = 0;
    this.top = 0;
  }

  setStops(stops, total) {
    // a favourite toggle re-sends the list reordered; keep the cursor on
    // the stop it was on
    const prev = this.stops?.[this.cursor];
    this.stops = stops;
    this.total = total;
    this.error = null;
    let idx = prev ? stops.findIndex((s) => s.id === prev.id) : -1;
    if (idx < 0) idx = Math.min(this.cursor, Math.max(0, stops.length - 1));
    this.cursor = idx;
    this.follow();
    this.draw();
  }

  setError(reason) {
    this.error = reason;
    this.draw();
  }

  onButton(which) {
    if (!this.stops?.length) return;
    if (which === "select") {
      const stop = this.stops[this.cursor];
      if (stop) this.onSelect(stop);
      return;
    }
    if (which === "select-long") {
      const stop = this.stops[this.cursor];
      if (stop) this.onToggleFav?.(stop);
      return;
    }
    const prev = this.cursor;
    if (which === "down")
      this.cursor = Math.min(this.stops.length - 1, this.cursor + 1);
    else if (which === "up") this.cursor = Math.max(0, this.cursor - 1);
    else return;
    // a hold parked against either end has nothing to redraw
    if (this.cursor === prev) return;
    this.follow();
    this.draw();
  }

  // scroll ahead: keep one row of preview beyond the cursor until the
  // list can scroll no further
  follow() {
    const rows = listRows();
    let s = this.top;
    s = Math.max(s, this.cursor + 2 - rows);
    s = Math.min(s, this.cursor - 1);
    this.top = Math.max(0, Math.min(s, this.stops.length - rows));
  }

  tick() {}

  draw() {
    if (!this.visible) return;
    const p = this.p;
    const r = p.render;
    r.begin();
    r.fillRectangle(p.c.bg, 0, 0, layout.width, layout.height);
    drawHeader(p, S.nearby, nowText());

    const top = layout.headerHeight + 2;
    if (this.error) {
      drawCentered(p, this.error, p.fontSmall, p.c.muted, top + 20);
    } else if (!this.stops) {
      drawCentered(p, S.searching, p.font, p.c.muted, top + 20);
    } else if (this.total === 0) {
      drawCentered(p, S.noStops, p.font, p.c.muted, top + 20);
    } else {
      let y = top;
      for (let i = this.top; i < this.stops.length; i++) {
        const inset = rowInset(y);
        if (inset < 0) break;
        const stop = this.stops[i];
        if (!stop) {
          y += layout.rowHeight;
          continue;
        }
        const selected = i === this.cursor;
        if (selected)
          r.fillRectangle(p.c.fg, 0, y, layout.width, layout.rowHeight);
        const fg = selected ? p.c.bg : p.c.fg;
        let x = inset + 2;
        if (stop.fav) {
          drawFavMark(r, p.c.delay, x, y + (layout.rowHeight >> 1));
          x += 12;
        }
        r.drawText(stop.name, selected ? p.fontBold : p.font, fg, x, y + 2);
        if (stop.distance != null) {
          const dist = distText(stop.distance);
          const distW = r.getTextWidth(dist, p.fontSmall);
          // blank the name where it would run under the distance
          if (!selected)
            r.fillRectangle(
              p.c.bg,
              layout.width - inset - distW - 6,
              y,
              distW + 6,
              layout.rowHeight,
            );
          r.drawText(
            dist,
            p.fontSmall,
            selected ? p.c.bg : p.c.muted,
            layout.width - inset - distW,
            y + 6,
          );
        }
        y += layout.rowHeight;
      }
    }
    if (layout.round) {
      // clock in the bottom arc, where rows no longer fit
      drawCentered(p, nowText(), p.fontSmall, p.c.muted, layout.height - 18);
    }
    r.end();
  }
}

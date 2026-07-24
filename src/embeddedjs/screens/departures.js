import { drawCentered, drawHeader, layout, nowText } from "chrome";
import classic from "classic";
import focus from "focus";
import grouped from "grouped";
import S from "strings";
import { parseRow } from "transport";

// The board's look is a user choice: long-press Select opens a picker that
// previews each design with the live board; the choice persists on-watch.
const DESIGNS = [grouped, focus, classic];

function loadDesign() {
  try {
    const id = localStorage.getItem("design");
    const i = DESIGNS.findIndex((d) => d.id === id);
    return i < 0 ? 0 : i;
  } catch {
    return 0;
  }
}

export default class DeparturesScreen {
  constructor(paint, onSelect) {
    this.p = paint;
    this.onSelect = onSelect;
    this.visible = false;
    this.board = null;
    this.error = null;
    this.scroll = 0;
    this.cursor = 0;
    this.pendingTitle = null;
    this.designIndex = loadDesign();
    this.picking = -1;
  }

  get design() {
    return DESIGNS[this.picking >= 0 ? this.picking : this.designIndex];
  }

  reset(title) {
    this.board = null;
    this.error = null;
    this.scroll = 0;
    this.cursor = 0;
    this.pendingTitle = title || null;
  }

  setBoard(board) {
    const d = this.design;
    // a refresh reorders the board; keep the cursor on the item it was
    // on, unless it sat at the top (then it should track the soonest)
    const prevKey =
      this.board && this.cursor > 0 ? d.itemKey(this, this.cursor) : null;
    this.board = board;
    this.error = null;
    let idx = 0;
    if (prevKey) {
      const count = d.rows(this);
      for (let i = 0; i < count; i++) {
        if (d.itemKey(this, i) === prevKey) {
          idx = i;
          break;
        }
      }
    }
    this.cursor = idx;
    if (idx === 0) this.scroll = 0;
    else this.follow();
    this.draw();
  }

  get selectedRow() {
    const raw = this.board?.rows[this.cursor];
    return raw ? parseRow(raw) : null;
  }

  setError(reason) {
    if (!this.board) this.error = reason;
    this.draw();
  }

  onButton(which) {
    if (this.picking >= 0) {
      if (which === "down") this.picking = (this.picking + 1) % DESIGNS.length;
      else if (which === "up")
        this.picking = (this.picking + DESIGNS.length - 1) % DESIGNS.length;
      else if (which === "select" || which === "select-long") {
        this.designIndex = this.picking;
        this.picking = -1;
        try {
          localStorage.setItem("design", DESIGNS[this.designIndex].id);
        } catch {
          // no persistence, the choice still holds for this run
        }
      } else return;
      // cursor semantics differ per design (groups vs single departures)
      this.cursor = 0;
      this.scroll = 0;
      this.draw();
      return;
    }
    if (which === "select-long") {
      this.picking = this.designIndex;
      this.cursor = 0;
      this.scroll = 0;
      this.draw();
      return;
    }
    if (!this.board?.rows.length) return;
    if (which === "select") {
      const sel = this.design.selected(this);
      if (sel) this.onSelect?.(sel);
      return;
    }
    const count = this.design.rows(this);
    const prev = this.cursor;
    if (which === "down") this.cursor = Math.min(count - 1, this.cursor + 1);
    else if (which === "up") this.cursor = Math.max(0, this.cursor - 1);
    else return;
    // a hold parked against either end has nothing to redraw
    if (this.cursor === prev) return;
    this.follow();
    this.draw();
  }

  // Back cancels the picker instead of popping the screen.
  onBack() {
    if (this.picking < 0) return false;
    this.picking = -1;
    this.cursor = 0;
    this.scroll = 0;
    this.draw();
    return true;
  }

  follow() {
    const per = this.design.perScreen();
    if (per <= 1) {
      this.scroll = this.cursor;
      return;
    }
    // scroll ahead: keep one row of preview beyond the cursor until the
    // list can scroll no further
    let s = this.scroll;
    s = Math.max(s, this.cursor + 2 - per);
    s = Math.min(s, this.cursor - 1);
    this.scroll = Math.max(0, Math.min(s, this.design.rows(this) - per));
  }

  tick() {
    this.draw();
  }

  draw() {
    if (!this.visible) return;
    const p = this.p;
    const r = p.render;
    r.begin();
    r.fillRectangle(p.c.bg, 0, 0, layout.width, layout.height);
    drawHeader(
      p,
      this.board ? this.board.stop : this.pendingTitle || "DVB",
      nowText(),
    );

    const top = layout.headerHeight + 2;
    if (this.error) {
      drawCentered(p, this.error, p.fontSmall, p.c.muted, top + 20);
    } else if (!this.board) {
      drawCentered(p, S.loading, p.font, p.c.muted, top + 20);
    } else if (this.board.total === 0) {
      drawCentered(p, S.noDepartures, p.font, p.c.muted, top + 20);
    } else {
      this.design.drawBoard(this);
    }

    if (this.picking >= 0) {
      // picker pill over the live preview
      const name = DESIGNS[this.picking].name;
      const w = r.getTextWidth(name, p.fontBold);
      const py = layout.height - (layout.round ? 48 : 32);
      const px = (layout.width - w - 20) >> 1;
      r.fillRectangle(p.c.fg, px, py, w + 20, 24);
      r.drawText(name, p.fontBold, p.c.bg, px + 10, py + 2);
    }
    r.end();
  }
}

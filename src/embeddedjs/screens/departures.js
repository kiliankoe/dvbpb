import { layout, rowInset, circleInset, etaMinutes, ageText, drawHeader, drawCentered, fitText } from "chrome";
import { parseRow } from "transport";

// Two text lines per grouped row: a colored band with line number and
// direction, the departure minutes below it.
const ROW_H = 48;

// beyond an hour, coarse hours read better than absurd minute counts
function timeText(t) {
	const mins = etaMinutes(t.when);
	if (mins > 60) return Math.floor(mins / 60) + "h";
	return mins + "'";
}

export default class DeparturesScreen {
	constructor(paint) {
		this.p = paint;
		this.visible = false;
		this.board = null;
		this.error = null;
		this.scroll = 0;
		this.cursor = 0;
		this.pendingTitle = null;
	}

	reset(title) {
		this.board = null;
		this.error = null;
		this.scroll = 0;
		this.cursor = 0;
		this.pendingTitle = title || null;
	}

	get visibleRows() {
		return Math.floor((layout.height - layout.headerHeight - 2) / ROW_H);
	}

	setBoard(board) {
		this.board = board;
		this.error = null;
		if (this.cursor >= board.rows.length) this.cursor = 0;
		const max = Math.max(0, board.rows.length - this.visibleRows);
		if (this.scroll > max) this.scroll = max;
		this.draw();
	}

	get selectedRow() {
		const raw = this.board && this.board.rows[this.cursor];
		return raw ? parseRow(raw) : null;
	}

	setError(reason) {
		if (!this.board) this.error = reason;
		this.draw();
	}

	onButton(which) {
		if (!this.board || !this.board.rows.length) return;
		if (which === "down") this.cursor = Math.min(this.board.rows.length - 1, this.cursor + 1);
		else if (which === "up") this.cursor = Math.max(0, this.cursor - 1);
		else return;
		// scroll ahead: keep one row of preview beyond the cursor until the
		// list can scroll no further
		const rows = this.visibleRows;
		let s = this.scroll;
		s = Math.max(s, this.cursor + 2 - rows);
		s = Math.min(s, this.cursor - 1);
		this.scroll = Math.max(0, Math.min(s, this.board.rows.length - rows));
		this.draw();
	}

	tick() {
		this.draw();
	}

	drawRow(row, y, selected) {
		const p = this.p;
		const r = p.render;
		const bg = row.times.every((t) => t.cancelled) && row.times.length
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
		const dir = fitText(r, row.direction, p.font, layout.width - 2 * bandInset - lineW - 12);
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
			color: t.cancelled ? p.c.muted
				: i === 0 ? (t.delayed ? p.c.delay : p.c.fg)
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
			if (s.strike) r.fillRectangle(s.color, x - 1, sy + (i === 0 ? 12 : 9), wBare[i] + 2, 2);
			// the comma is a separator, not part of the time, so it stays muted
			if (i < count - 1) r.drawText(",", s.font, p.c.muted, x + wBare[i], sy);
			x += wFull[i] + 4;
		}
	}

	draw() {
		if (!this.visible) return;
		const p = this.p;
		const r = p.render;
		r.begin();
		r.fillRectangle(p.c.bg, 0, 0, layout.width, layout.height);
		drawHeader(p, this.board ? this.board.stop : (this.pendingTitle || "DVB"),
			this.board ? ageText(this.board.received) : null);

		const top = layout.headerHeight + 2;
		if (this.error) {
			drawCentered(p, this.error, p.fontSmall, p.c.muted, top + 20);
		} else if (!this.board) {
			drawCentered(p, "Lade…", p.font, p.c.muted, top + 20);
		} else if (this.board.total === 0) {
			drawCentered(p, "Keine Abfahrten", p.font, p.c.muted, top + 20);
		} else {
			let y = top;
			for (let i = this.scroll; i < this.board.rows.length; i++) {
				if (rowInset(y, ROW_H) < 0) break;
				const row = this.board.rows[i];
				if (row) this.drawRow(parseRow(row), y, i === this.cursor);
				y += ROW_H;
			}
			if (layout.round && this.board.received) {
				// age indicator in the bottom arc, where rows no longer fit
				drawCentered(p, ageText(this.board.received), p.fontSmall, p.c.muted, layout.height - 18);
			}
		}
		r.end();
	}
}

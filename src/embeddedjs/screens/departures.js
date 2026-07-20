import { layout, rowInset, etaMinutes, ageText, drawHeader, drawCentered, fitText } from "chrome";
import { parseRow } from "transport";

// Two text lines per grouped row: a colored band with line number and
// direction, the departure minutes below it.
const ROW_H = 48;

// beyond an hour, coarse hours read better than absurd minute counts (and
// a "+n" delay label stops mattering at that range)
function timeText(t) {
	const mins = etaMinutes(t.when);
	if (mins > 60) return Math.floor(mins / 60) + "h";
	let s = mins + "'";
	if (t.delay > 0) s += "+" + t.delay;
	return s;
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

	drawRow(row, y, inset, selected) {
		const p = this.p;
		const r = p.render;
		const bg = row.times.every((t) => t.cancelled) && row.times.length
			? p.c.muted
			: p.motColors[row.mot] || p.motColors[0];

		// top line: full-width band with line number and direction; the
		// cursor inverts it to white-on-black
		const bandH = 22;
		const bandBg = selected ? p.c.fg : bg;
		const bandFg = selected ? p.c.bg : p.c.badgeText;
		r.fillRectangle(bandBg, 0, y, layout.width, bandH);
		r.drawText(row.line, p.fontBold, bandFg, inset + 2, y + 1);
		const lineW = r.getTextWidth(row.line, p.fontBold);
		const dir = fitText(r, row.direction, p.font, layout.width - 2 * inset - lineW - 12);
		r.drawText(dir, p.font, bandFg, inset + lineW + 10, y + 1);

		// second line: departure times on the dark background — the next one
		// large and white, the later ones smaller and muted; drop from the
		// end if they run out of width
		const segs = row.times.map((t, i) => ({
			text: timeText(t),
			font: i === 0 ? p.fontBig : p.fontBold,
			color: t.cancelled ? p.c.cancelled
				: t.delayed ? p.c.delay
				: i === 0 ? p.c.fg : p.c.muted,
		}));
		const widths = segs.map((s) => r.getTextWidth(s.text + ",", s.font));
		const maxTimes = layout.width - 2 * inset - 4;
		let count = segs.length;
		const total = (n) => {
			let w = 0;
			for (let i = 0; i < n; i++) w += widths[i] + 4;
			return w;
		};
		while (count > 1 && total(count) > maxTimes) count--;
		let x = inset + 2;
		const ty = y + bandH;
		for (let i = 0; i < count; i++) {
			const last = i === count - 1;
			const s = segs[i];
			// smaller entries sit lower so the baselines roughly align
			r.drawText(s.text + (last ? "" : ","), s.font, s.color, x, i === 0 ? ty : ty + 5);
			x += widths[i] + 4;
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
				const inset = rowInset(y, ROW_H);
				if (inset < 0) break;
				const row = this.board.rows[i];
				if (row) this.drawRow(parseRow(row), y, inset, i === this.cursor);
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

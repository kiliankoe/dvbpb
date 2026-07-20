import { layout, rowInset, listRows, etaMinutes, clockText, CLOCK_AFTER_MINUTES, ageText, drawHeader, drawCentered } from "chrome";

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

	setBoard(board) {
		this.board = board;
		this.error = null;
		if (this.cursor >= board.rows.length) this.cursor = 0;
		const max = Math.max(0, board.rows.length - listRows());
		if (this.scroll > max) this.scroll = max;
		this.draw();
	}

	get selectedRow() {
		return this.board ? this.board.rows[this.cursor] : null;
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
		if (this.cursor < this.scroll) this.scroll = this.cursor;
		if (this.cursor >= this.scroll + listRows()) this.scroll = this.cursor - listRows() + 1;
		this.draw();
	}

	tick() {
		this.draw();
	}

	drawRow(row, y, inset, selected) {
		const p = this.p;
		const r = p.render;
		const right = layout.width - inset;
		const rowBg = selected ? p.c.fg : p.c.bg;
		const rowFg = selected ? p.c.bg : p.c.fg;

		if (selected) r.fillRectangle(p.c.fg, 0, y, layout.width, layout.rowHeight);

		const badgeColor = row.cancelled ? p.c.muted : p.motColors[row.mot] || p.motColors[0];
		// badge bleeds to the screen edge; the number stays centered in the
		// part that's inside the inset (and, on round, inside the circle)
		r.fillRectangle(badgeColor, 0, y + 2, inset + layout.badgeWidth, layout.rowHeight - 4);
		const lineW = r.getTextWidth(row.line, p.fontBold);
		r.drawText(row.line, p.fontBold, p.c.badgeText,
			inset + Math.max(2, (layout.badgeWidth - lineW) >> 1), y + 2);

		r.drawText(row.direction, selected ? p.fontBold : p.font,
			row.cancelled ? p.c.cancelled : rowFg, inset + layout.badgeWidth + 6, y + 2);

		let eta, etaColor;
		if (row.cancelled) {
			eta = "X";
			etaColor = p.c.cancelled;
		} else {
			const mins = etaMinutes(row.when);
			if (mins > CLOCK_AFTER_MINUTES) {
				eta = clockText(row.when);
			} else {
				eta = mins + "'";
				if (row.delay > 0) eta += "+" + row.delay;
			}
			etaColor = row.delay > 0 ? p.c.delay : rowFg;
		}
		const etaW = r.getTextWidth(eta, p.fontBold);
		// direction may run under the eta; blank its background first
		r.fillRectangle(rowBg, right - etaW - 6, y, etaW + 6, layout.rowHeight);
		r.drawText(eta, p.fontBold, etaColor, right - etaW, y + 2);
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
				const inset = rowInset(y);
				if (inset < 0) break;
				const row = this.board.rows[i];
				if (row) this.drawRow(row, y, inset, i === this.cursor);
				y += layout.rowHeight;
			}
			if (layout.round && this.board.received) {
				// age indicator in the bottom arc, where rows no longer fit
				drawCentered(p, ageText(this.board.received), p.fontSmall, p.c.muted, layout.height - 18);
			}
		}
		r.end();
	}
}

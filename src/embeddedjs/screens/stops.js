import { layout, rowInset, listRows, drawHeader, drawCentered } from "chrome";

function distText(metres) {
	if (metres < 1000) return metres + "m";
	return (metres / 1000).toFixed(1) + "km";
}

export default class StopsScreen {
	constructor(paint, onSelect) {
		this.p = paint;
		this.onSelect = onSelect;
		this.visible = false;
		this.stops = null;
		this.total = null;
		this.error = null;
		this.cursor = 0;
		this.top = 0;
	}

	setStops(stops, total) {
		this.stops = stops;
		this.total = total;
		this.error = null;
		if (this.cursor >= stops.length) this.cursor = 0;
		this.draw();
	}

	setError(reason) {
		this.error = reason;
		this.draw();
	}

	onButton(which) {
		if (!this.stops || !this.stops.length) return;
		if (which === "select") {
			const stop = this.stops[this.cursor];
			if (stop) this.onSelect(stop);
			return;
		}
		if (which === "down") this.cursor = Math.min(this.stops.length - 1, this.cursor + 1);
		else if (which === "up") this.cursor = Math.max(0, this.cursor - 1);
		else return;
		// scroll ahead: keep one row of preview beyond the cursor until the
		// list can scroll no further
		const rows = listRows();
		let s = this.top;
		s = Math.max(s, this.cursor + 2 - rows);
		s = Math.min(s, this.cursor - 1);
		this.top = Math.max(0, Math.min(s, this.stops.length - rows));
		this.draw();
	}

	tick() {}

	draw() {
		if (!this.visible) return;
		const p = this.p;
		const r = p.render;
		r.begin();
		r.fillRectangle(p.c.bg, 0, 0, layout.width, layout.height);
		drawHeader(p, "In der Nähe", null);

		const top = layout.headerHeight + 2;
		if (this.error) {
			drawCentered(p, this.error, p.fontSmall, p.c.muted, top + 20);
		} else if (!this.stops) {
			drawCentered(p, "Suche…", p.font, p.c.muted, top + 20);
		} else if (this.total === 0) {
			drawCentered(p, "Keine Haltestellen", p.font, p.c.muted, top + 20);
		} else {
			let y = top;
			for (let i = this.top; i < this.stops.length; i++) {
				const inset = rowInset(y);
				if (inset < 0) break;
				const stop = this.stops[i];
				if (!stop) { y += layout.rowHeight; continue; }
				const selected = i === this.cursor;
				if (selected) r.fillRectangle(p.c.fg, 0, y, layout.width, layout.rowHeight);
				const fg = selected ? p.c.bg : p.c.fg;
				r.drawText(stop.name, selected ? p.fontBold : p.font, fg, inset + 2, y + 2);
				if (stop.distance != null) {
					const dist = distText(stop.distance);
					const distW = r.getTextWidth(dist, p.fontSmall);
					// blank the name where it would run under the distance
					if (!selected) r.fillRectangle(p.c.bg, layout.width - inset - distW - 6, y, distW + 6, layout.rowHeight);
					r.drawText(dist, p.fontSmall, selected ? p.c.bg : p.c.muted,
						layout.width - inset - distW, y + 6);
				}
				y += layout.rowHeight;
			}
		}
		r.end();
	}
}

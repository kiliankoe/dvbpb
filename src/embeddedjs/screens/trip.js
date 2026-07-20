import { layout, rowInset, listRows, nowSeconds, clockText, CLOCK_AFTER_MINUTES, drawHeader, drawCentered } from "chrome";
import { POS } from "transport";

function etaText(when) {
	const mins = Math.floor((when - nowSeconds()) / 60);
	if (mins <= 0) return "jetzt";
	if (mins > CLOCK_AFTER_MINUTES) return clockText(when);
	return mins + "'";
}

export default class TripScreen {
	constructor(paint) {
		this.p = paint;
		this.visible = false;
		this.title = "Fahrt";
		this.stops = null;
		this.error = null;
		this.scroll = 0;
	}

	reset(title) {
		this.title = title || "Fahrt";
		this.stops = null;
		this.error = null;
		this.scroll = 0;
	}

	setTrip(stops) {
		this.stops = stops;
		this.error = null;
		this.draw();
	}

	setError(reason) {
		if (!this.stops) this.error = reason;
		this.draw();
	}

	onButton(which) {
		if (!this.stops) return;
		const max = Math.max(0, this.stops.length - listRows());
		if (which === "down") this.scroll = Math.min(max, this.scroll + 2);
		else if (which === "up") this.scroll = Math.max(0, this.scroll - 2);
		else return;
		this.draw();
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
		drawHeader(p, this.title, null);

		const top = layout.headerHeight + 2;
		if (this.error) {
			drawCentered(p, this.error, p.fontSmall, p.c.muted, top + 20);
		} else if (!this.stops) {
			drawCentered(p, "Lade…", p.font, p.c.muted, top + 20);
		} else {
			let y = top;
			for (let i = this.scroll; i < this.stops.length; i++) {
				const inset = rowInset(y);
				if (inset < 0) break;
				const stop = this.stops[i];
				const current = stop.position === POS.CURRENT;
				const cy = y + (layout.rowHeight >> 1);
				const dotX = inset + 8;

				// timeline: connecting line plus a dot per stop
				if (i > this.scroll) r.fillRectangle(p.c.muted, dotX - 1, y - 4, 2, (layout.rowHeight >> 1) + 4);
				if (i < this.stops.length - 1) r.fillRectangle(p.c.muted, dotX - 1, cy, 2, (layout.rowHeight >> 1) + 4);
				const dot = current ? 5 : 3;
				r.fillRectangle(current ? p.c.fg : p.c.muted, dotX - dot, cy - dot, dot * 2, dot * 2);

				r.drawText(stop.name, current ? p.fontBold : p.font,
					stop.cancelled ? p.c.cancelled : p.c.fg, dotX + 12, y + 2);

				const eta = stop.cancelled ? "X" : etaText(stop.when);
				const etaW = r.getTextWidth(eta, p.fontSmall);
				r.fillRectangle(p.c.bg, layout.width - inset - etaW - 6, y, etaW + 6, layout.rowHeight);
				r.drawText(eta, p.fontSmall, stop.cancelled ? p.c.cancelled : p.c.muted,
					layout.width - inset - etaW, y + 6);
				y += layout.rowHeight;
			}
		}
		r.end();
	}
}

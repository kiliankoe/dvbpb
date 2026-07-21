import { layout, rowInset, listRows, nowSeconds, clockText, CLOCK_AFTER_MINUTES, drawHeader, drawCentered, fitText } from "chrome";
import { POS } from "transport";
import S from "strings";

// Rounded up: a stop 30 s out is "1'", not a misleading "now" — that is
// reserved for the moment the vehicle is actually there.
function etaText(when) {
	const mins = Math.ceil((when - nowSeconds()) / 60);
	if (mins <= 0) return S.now;
	if (mins > CLOCK_AFTER_MINUTES) return clockText(when);
	return mins + "'";
}

// Perlschnur of the selected trip: the stop sequence as a timeline, colored
// in the line's Mot color up to where the vehicle currently is (the last
// stop whose departure time has passed — the API has no explicit vehicle
// position). The requested stop is the inverted row.
export default class TripScreen {
	constructor(paint) {
		this.p = paint;
		this.visible = false;
		this.ref = null;
		this.stops = null;
		this.error = null;
		this.scroll = 0;
		this.autoScroll = true;
	}

	reset(sel) {
		this.ref = sel;
		this.stops = null;
		this.error = null;
		this.scroll = 0;
		this.autoScroll = true;
	}

	setTrip(stops) {
		this.stops = stops;
		this.error = null;
		if (this.autoScroll) this.followVehicle();
		this.draw();
	}

	// index of the last stop the vehicle already departed
	lastPassed() {
		const now = nowSeconds();
		let passed = -1;
		this.stops.forEach((s, i) => {
			if (s.when <= now) passed = i;
		});
		return passed;
	}

	// Anchor the boarding stop low in view with the approaching vehicle
	// above it; while the vehicle is further out (or already past), follow
	// the vehicle instead so the progress stays on screen.
	followVehicle() {
		const rows = listRows();
		const passed = this.lastPassed();
		const own = this.stops.findIndex((s) => s.pos === POS.CURRENT);
		let s = own >= 0 ? own - (rows - 2) : 0;
		s = Math.max(s, passed - (rows - 2));
		if (passed >= 0) s = Math.min(s, passed);
		this.scroll = Math.max(0, Math.min(s, this.stops.length - rows));
	}

	setError(reason) {
		if (!this.stops) this.error = reason;
		this.draw();
	}

	onButton(which) {
		if (!this.stops) return;
		const max = Math.max(0, this.stops.length - listRows());
		if (which === "down") this.scroll = Math.min(max, this.scroll + 1);
		else if (which === "up") this.scroll = Math.max(0, this.scroll - 1);
		else return;
		// a refresh shouldn't yank the view back while the user is exploring
		this.autoScroll = false;
		this.draw();
	}

	tick() {
		this.draw();
	}

	draw() {
		if (!this.visible) return;
		const p = this.p;
		const r = p.render;
		const mot = this.ref ? p.motColors[this.ref.mot] || p.motColors[0] : p.c.fg;
		r.begin();
		r.fillRectangle(p.c.bg, 0, 0, layout.width, layout.height);
		drawHeader(p, this.ref ? this.ref.line + "  " + this.ref.direction : S.trip,
			null, mot, p.c.badgeText);

		const top = layout.headerHeight + 2;
		if (this.error) {
			drawCentered(p, this.error, p.fontSmall, p.c.muted, top + 20);
		} else if (!this.stops) {
			drawCentered(p, S.loading, p.font, p.c.muted, top + 20);
		} else {
			const now = nowSeconds();
			const passed = this.lastPassed();

			// a straight string of pearls: anchor the dot column at the deepest
			// inset among the visible rows, or it stair-steps along the circle
			let dotX = 0;
			for (let yy = top; rowInset(yy) >= 0; yy += layout.rowHeight) {
				dotX = Math.max(dotX, rowInset(yy));
			}
			dotX += 8;

			let y = top;
			for (let i = this.scroll; i < this.stops.length; i++) {
				const inset = rowInset(y);
				if (inset < 0) break;
				const stop = this.stops[i];
				// the boarding stop gets a band in the line's color — a white
				// inversion would read as a cursor, which this list has none of
				const own = stop.pos === POS.CURRENT;
				const rowBg = own ? mot : p.c.bg;
				if (own) r.fillRectangle(rowBg, 0, y, layout.width, layout.rowHeight);
				// the line's color turns white on the own row's colored band
				const motOn = own ? p.c.badgeText : mot;
				const cy = y + (layout.rowHeight >> 1);
				// timeline: two half-segments per row, colored where the
				// vehicle has already been. Only the run's true first and last
				// stop terminate the string — a scrolled-off neighbor still
				// gets its connecting stub.
				if (i > 0) {
					const y0 = i === this.scroll ? y : y - 4; // stay off the header
					r.fillRectangle(i <= passed ? motOn : p.c.muted, dotX - 1, y0, 2, cy - y0);
				}
				if (i < this.stops.length - 1) {
					r.fillRectangle(i + 1 <= passed ? motOn : p.c.muted, dotX - 1, cy, 2, (layout.rowHeight >> 1) + 4);
				}
				if (i <= passed) {
					// filled up to the vehicle, which gets the biggest dot
					const d = i === passed ? 6 : 4;
					r.fillRectangle(motOn, dotX - d, cy - d, d * 2, d * 2);
				} else {
					// hollow ring for stops still ahead
					r.fillRectangle(own ? p.c.badgeText : p.c.muted, dotX - 4, cy - 4, 8, 8);
					r.fillRectangle(rowBg, dotX - 2, cy - 2, 4, 4);
				}

				// stops the vehicle already left show no time — the colored
				// string marks them; the boarding stop keeps its "now"
				const behind = stop.when <= now;
				const eta = stop.cancelled ? "X" : behind && !own ? null : etaText(stop.when);
				let etaX = layout.width - inset;
				if (eta) {
					const etaFont = own ? p.fontBold : p.fontSmall;
					const etaW = r.getTextWidth(eta, etaFont);
					etaX -= etaW;
					r.drawText(eta, etaFont, own ? p.c.badgeText : stop.cancelled ? p.c.cancelled : p.c.muted,
						etaX, y + (own ? 4 : 6));
				}

				const nameColor = own ? p.c.badgeText
					: stop.cancelled ? p.c.cancelled
					: i < passed ? p.c.muted
					: p.c.fg;
				const nameFont = own ? p.fontBold : p.font;
				r.drawText(fitText(r, stop.name, nameFont, etaX - 8 - (dotX + 12)),
					nameFont, nameColor, dotX + 12, y + 2);
				y += layout.rowHeight;
			}
		}
		r.end();
	}
}

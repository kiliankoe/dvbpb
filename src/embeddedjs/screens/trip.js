import {
  CLOCK_AFTER_MINUTES,
  circleInset,
  clockText,
  drawCentered,
  drawHeader,
  fitText,
  layout,
  listRows,
  nowSeconds,
  nowText,
  rowInset,
} from "chrome";
import S from "strings";
import { POS } from "transport";

// Rounded up: a stop 30 s out reads "1'"; once the time passes, the caller
// drops the ETA entirely — the colored string marks reached stops.
function etaText(when) {
  const mins = Math.ceil((when - nowSeconds()) / 60);
  if (mins > CLOCK_AFTER_MINUTES) return clockText(when);
  return mins + "'";
}

// The string hugs the display's left edge: straight on rect screens, an arc
// parallel to the bezel on round ones. Poco has no line primitive, so the
// curve is scanlines grouped into thin rectangles wherever x is constant.
function stringX(y) {
  return layout.inset + circleInset(y, y) + 8;
}

function drawString(r, color, y0, y1) {
  let ys = y0;
  let x = stringX(y0);
  for (let y = y0 + 1; y < y1; y++) {
    const nx = stringX(y);
    if (nx === x) continue;
    r.fillRectangle(color, x - 1, ys, 2, y - ys);
    ys = y;
    x = nx;
  }
  r.fillRectangle(color, x - 1, ys, 2, y1 - ys);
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
    this.follow = true;
  }

  reset(sel) {
    this.ref = sel;
    this.stops = null;
    this.error = null;
    this.scroll = 0;
    this.follow = true;
  }

  setTrip(stops) {
    const first = !this.stops;
    this.stops = stops;
    this.error = null;
    // open with the vehicle no lower than the second row, so the first
    // glance shows mostly what's still ahead; the middle-row lock takes
    // over once the vehicle has wandered down that far
    if (first) this.scroll = this.clampScroll(this.lastPassed() - 1);
    this.keepCentered();
    this.draw();
  }

  // once the vehicle reached the terminus there's nothing left to refresh —
  // and a finished run's query anchor would drift to the line's next run
  finished() {
    return !!this.stops && this.lastPassed() >= this.stops.length - 1;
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

  clampScroll(s) {
    return Math.max(0, Math.min(s, this.stops.length - listRows()));
  }

  midRow() {
    return listRows() >> 1;
  }

  // The view rides along with the vehicle, holding it on the middle row once
  // it has drifted down that far. Above the middle nothing moves, so after the
  // opening placement the vehicle wanders down the screen before the lock
  // kicks in, and a manual scroll forward simply waits for the vehicle to
  // catch up. Scrolling back drops the lock (onButton); re-arming it only
  // once the vehicle sits at or above the middle again is what keeps the next
  // tick from yanking the view forward while the user is looking at earlier
  // stops.
  keepCentered() {
    const mid = this.midRow();
    const passed = this.lastPassed();
    const row = passed - this.scroll;
    if (row <= mid) this.follow = true;
    if (this.follow && row > mid) this.scroll = this.clampScroll(passed - mid);
  }

  setError(reason) {
    if (!this.stops) this.error = reason;
    this.draw();
  }

  onButton(which) {
    if (!this.stops) return;
    const prev = this.scroll;
    if (which === "down") this.scroll = this.clampScroll(this.scroll + 1);
    else if (which === "up") this.scroll = this.clampScroll(this.scroll - 1);
    else return;
    // a hold parked against either end has nothing to redraw, and the lock
    // below can only come out the way it went in while the view sits still
    if (this.scroll === prev) return;
    // Re-derive the lock right here rather than clearing it and waiting for
    // the next tick: a stop passing inside that window would push the vehicle
    // below the middle with the lock still down, losing it for good.
    this.follow = this.lastPassed() - this.scroll <= this.midRow();
    this.draw();
  }

  tick() {
    // the vehicle advances with the clock, not just with a refresh
    if (this.stops) this.keepCentered();
    this.draw();
  }

  draw() {
    if (!this.visible) return;
    const p = this.p;
    const r = p.render;
    const mot = this.ref ? p.motColors[this.ref.mot] || p.motColors[0] : p.c.fg;
    r.begin();
    r.fillRectangle(p.c.bg, 0, 0, layout.width, layout.height);
    drawHeader(
      p,
      this.ref ? this.ref.line + "  " + this.ref.direction : S.trip,
      nowText(),
      mot,
      p.c.badgeText,
    );

    const top = layout.headerHeight + 2;
    if (this.error) {
      drawCentered(p, this.error, p.fontSmall, p.c.muted, top + 20);
    } else if (!this.stops) {
      drawCentered(p, S.loading, p.font, p.c.muted, top + 20);
    } else {
      const now = nowSeconds();
      const passed = this.lastPassed();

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
        const dotX = stringX(cy);
        // timeline: two half-segments per row, colored where the
        // vehicle has already been. Only the run's true first and last
        // stop terminate the string — a scrolled-off neighbor still
        // gets its connecting stub. The stubs reach 4 px into the
        // neighboring rows, so each piece picks the white variant by
        // the band it lands on, not by the row that draws it.
        const seg = (y0, y1, isPassed, onBand) => {
          if (y1 <= y0) return;
          drawString(
            r,
            isPassed ? (onBand ? p.c.badgeText : mot) : p.c.muted,
            y0,
            y1,
          );
        };
        const prevOwn = i > 0 && this.stops[i - 1].pos === POS.CURRENT;
        const nextOwn =
          i + 1 < this.stops.length && this.stops[i + 1].pos === POS.CURRENT;
        const yb = y + layout.rowHeight;
        if (i > 0) {
          const aPassed = i <= passed;
          // stay off the header on the first visible row
          if (i !== this.scroll) seg(y - 4, y, aPassed, prevOwn);
          seg(y, cy, aPassed, own);
        }
        if (i < this.stops.length - 1) {
          const bPassed = i + 1 <= passed;
          seg(cy, yb, bPassed, own);
          seg(yb, cy + (layout.rowHeight >> 1) + 4, bPassed, nextOwn);
        }
        if (i <= passed) {
          // filled up to the vehicle, which gets the biggest dot
          const d = i === passed ? 6 : 4;
          r.fillRectangle(motOn, dotX - d, cy - d, d * 2, d * 2);
        } else {
          // hollow ring for stops still ahead
          r.fillRectangle(
            own ? p.c.badgeText : p.c.muted,
            dotX - 4,
            cy - 4,
            8,
            8,
          );
          r.fillRectangle(rowBg, dotX - 2, cy - 2, 4, 4);
        }

        // stops the vehicle already reached show no time — the colored
        // string and the filled dots mark them
        const eta = stop.cancelled
          ? "X"
          : stop.when <= now
            ? null
            : etaText(stop.when);
        let etaX = layout.width - inset;
        if (eta) {
          const etaFont = own ? p.fontBold : p.fontSmall;
          const etaW = r.getTextWidth(eta, etaFont);
          etaX -= etaW;
          r.drawText(
            eta,
            etaFont,
            own ? p.c.badgeText : stop.cancelled ? p.c.cancelled : p.c.muted,
            etaX,
            y + (own ? 4 : 6),
          );
        }

        const nameColor = own
          ? p.c.badgeText
          : stop.cancelled
            ? p.c.cancelled
            : i < passed
              ? p.c.muted
              : p.c.fg;
        const nameFont = own ? p.fontBold : p.font;
        // the dot sits at the row-center inset; the name spans the whole
        // row height, so on steep arc rows it needs the row's full inset
        const nameX = Math.max(dotX + 12, inset + 8);
        r.drawText(
          fitText(r, stop.name, nameFont, etaX - 8 - nameX),
          nameFont,
          nameColor,
          nameX,
          y + 2,
        );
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

import Poco from "commodetto/Poco";
import Timer from "timer";
import Button from "pebble/button";
import Transport from "transport";
import createPaint from "paint";
import DeparturesScreen from "departures";
import StopsScreen from "stops";
// The trip screen (screens/trip.js) is parked: the SDK 4.17 emulator
// firmware ignores the heap sizes in mdbl.c (fixed in PebbleOS 4.22,
// 2026-07-03) and three screens don't fit its ~32 KB XS machine. Once the
// SDK's emulator firmware catches up: import TripScreen here, add
// "./screens/trip" to src/embeddedjs/manifest.json, construct it, route
// onTrip/select — pkjs and the wire protocol already support it.

const TICK_MS = 5000;
const REFRESH_MS = 30000;

const render = new Poco(screen);
const paint = createPaint(render);

// tiny screen stack: top screen is visible and gets the buttons
const stack = [];

function top() {
	return stack[stack.length - 1];
}

function setStack(screens) {
	for (const s of stack) s.visible = false;
	stack.length = 0;
	for (const s of screens) stack.push(s);
	for (const s of stack) s.visible = s === top();
	top()?.draw();
}

function push(screenObj) {
	const t = top();
	if (t) t.visible = false;
	stack.push(screenObj);
	screenObj.visible = true;
	screenObj.draw();
}

function pop() {
	if (stack.length <= 1) {
		watch.exit();
		return;
	}
	stack.pop().visible = false;
	const t = top();
	t.visible = true;
	t.draw();
	// smart entry seats the stops screen under the board without data;
	// fetch it the first time the user actually backs into it
	if (t === stops && !stops.stops) transport.requestNearby();
}

const departures = new DeparturesScreen(paint);
const stops = new StopsScreen(paint, (stop) => {
	departures.reset(stop.name);
	transport.requestDepartures(stop.id);
	push(departures);
});

const transport = new Transport({
	onBoard(board) {
		departures.setBoard(board);
		// smart entry answered with a board directly (the boot splash is the
		// bare departures screen); seat the stops list underneath so Back
		// leads there instead of exiting
		if (!stack.includes(stops)) setStack([stops, departures]);
	},
	onStops(list, total) {
		stops.setStops(list, total);
		if (!stack.includes(stops)) setStack([stops]);
	},
	onError(reason) {
		top()?.setError(reason);
	},
});

// Select fires on release so holding it can mean something else (the
// departures screen opens its design picker on a long press).
const HOLD_MS = 500;
const bootTime = Date.now();
let selectHold = null;
new Button({
	types: ["up", "down", "select", "back"],
	onPush(state, which) {
		if (which === "select") {
			if (state) {
				// the Select that launched the app can still be down when we
				// start; don't let it grow into a long press
				if (Date.now() - bootTime < 1000) return;
				selectHold = Timer.set(() => {
					selectHold = null;
					top()?.onButton("select-long");
				}, HOLD_MS);
			} else if (selectHold) {
				Timer.clear(selectHold);
				selectHold = null;
				top()?.onButton("select");
			}
			return;
		}
		if (!state) return;
		// a screen may consume Back (e.g. to cancel its picker)
		if (which === "back") {
			if (!top()?.onBack?.()) pop();
		} else {
			top()?.onButton(which);
		}
	},
});

// boot: the departures screen doubles as splash while pkjs decides
setStack([departures]);
transport.requestInit();

Timer.repeat(() => top()?.tick(), TICK_MS);
Timer.repeat(() => {
	if (top() === departures && departures.board) {
		transport.requestDepartures(departures.board.stopId);
	}
}, REFRESH_MS);

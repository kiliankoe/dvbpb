import Poco from "commodetto/Poco";
import DeparturesScreen from "departures";
import createPaint from "paint";
import Button from "pebble/button";
import StopsScreen from "stops";
import Timer from "timer";
import Transport from "transport";
import TripScreen from "trip";

const TICK_MS = 5000;
const REFRESH_MS = 30000;
// the trip view is for watching a vehicle close in, so it refreshes faster
const TRIP_REFRESH_MS = 15000;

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
  // a stay on the trip screen leaves the board stale; top it up right away
  if (
    t === departures &&
    departures.board &&
    Date.now() - departures.board.received > 10000
  ) {
    transport.requestDepartures(departures.board.stopId);
  }
}

const trip = new TripScreen(paint);
const departures = new DeparturesScreen(paint, (sel) => {
  trip.reset(sel);
  transport.requestTrip(sel);
  push(trip);
});
const stops = new StopsScreen(
  paint,
  (stop) => {
    departures.reset(stop.name);
    transport.requestDepartures(stop.id);
    push(departures);
  },
  (stop) => transport.requestToggleFav(stop.id),
);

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
  onTrip(stopsList) {
    trip.setTrip(stopsList);
  },
  onError(reason) {
    top()?.setError(reason);
  },
});

// What counts as holding a button rather than pressing it, for Select's long
// press and for the Up/Down repeat alike. Select fires on release so holding
// it can mean something else (the departures screen opens its design picker).
const HOLD_MS = 500;
// Once a hold passes that bar, Up/Down keep the list moving at a steady rate.
// No ramp-up, so the scroll reads as one continuous glide.
const REPEAT_MS = 150;
const bootTime = Date.now();
let selectDown = false;
let selectHold = null;
let repeatKey = null;
let repeatTimer = null;

function stopRepeat() {
  if (repeatTimer) Timer.clear(repeatTimer);
  repeatTimer = null;
  repeatKey = null;
}

function startRepeat(which) {
  const screen = top();
  repeatKey = which;
  // bound to the screen the hold started on: a Back or Select part way
  // through a hold must not scroll whatever comes up next
  const step = () => {
    if (top() === screen) screen.onButton(which);
  };
  // an ordinary press outlasts a few frames, so the repeat waits out the
  // hold bar first — otherwise a single tap would run off by a few rows
  repeatTimer = Timer.set(() => {
    // swap the handle before stepping: the one-shot is spent, and a
    // release arriving after it fired must clear the repeat instead
    repeatTimer = Timer.repeat(step, REPEAT_MS);
    step();
  }, HOLD_MS);
}

new Button({
  types: ["up", "down", "select", "back"],
  onPush(state, which) {
    if (which === "select") {
      if (state) {
        // a held key can auto-repeat press events (e.g. the emulator
        // keyboard); re-arming the hold timer on each would fire
        // select-long repeatedly and leave a stray timer pending at
        // release, turning every long press into a select as well
        if (selectDown) return;
        selectDown = true;
        // the Select that launched the app can still be down when we
        // start; don't let it grow into a long press
        if (Date.now() - bootTime < 1000) return;
        selectHold = Timer.set(() => {
          selectHold = null;
          top()?.onButton("select-long");
        }, HOLD_MS);
      } else {
        selectDown = false;
        if (selectHold) {
          Timer.clear(selectHold);
          selectHold = null;
          top()?.onButton("select");
        }
      }
      return;
    }
    if (which === "up" || which === "down") {
      if (!state) {
        if (repeatKey === which) stopRepeat();
        return;
      }
      // a held key can auto-repeat push events (e.g. the emulator
      // keyboard); the repeat timer already carries the hold
      if (repeatKey === which) return;
      // the other direction losing its hold to this one is fine, a watch
      // has one finger per button anyway
      stopRepeat();
      top()?.onButton(which);
      startRepeat(which);
      return;
    }
    // a screen may consume Back (e.g. to cancel its picker)
    if (which === "back" && state) {
      if (!top()?.onBack?.()) pop();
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
Timer.repeat(() => {
  if (top() === trip && trip.ref && !trip.finished())
    transport.requestTrip(trip.ref);
}, TRIP_REFRESH_MS);

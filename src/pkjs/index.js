var favorites = require("./favorites");
var http = require("./http");
var protocol = require("./protocol");
var reminders = require("./reminders");
var dm = require("./vvo/dm");
var gk4 = require("./vvo/gk4");
var pointfinder = require("./vvo/pointfinder");
var trip = require("./vvo/trip");

// One message in flight at a time; AppMessage has no queue on the phone side.
var queue = [];
var sending = false;

// Stop coordinates from the last nearby lookup, so a later stop selection can
// be persisted with coords for the smart-entry distance check.
var knownStops = {};

// The last board sent to the watch; trip requests reference a departure by
// line + direction + time, so no trip ids or time tokens have to cross the
// Bluetooth link.
var lastBoard = null;

// The last stops response's ingredients, so a favourite toggle can re-send
// the merged list without a new location fix or network round trip.
var lastStopsCtx = { nearby: [], gk: null };

// When there's no usable location and no history, show a central hub rather
// than an error (also what the emulator lands on, its GeoIP location being
// outside the VVO area).
var DEFAULT_STOP = {
  id: "33000028",
  name: "Hauptbahnhof",
  easting: 4621731,
  northing: 5657519,
};
knownStops[DEFAULT_STOP.id] = DEFAULT_STOP;

// Central stops offered when the stop list is opened without a usable
// location (e.g. the emulator), instead of a dead-end error. No distances —
// there's nothing to measure from.
var FALLBACK_STOPS = [
  DEFAULT_STOP,
  { id: "33000013", name: "Albertplatz", easting: 4622549, northing: 5660141 },
  { id: "33000037", name: "Postplatz", easting: 4621656, northing: 5658731 },
  {
    id: "33000005",
    name: "Pirnaischer Platz",
    easting: 4622394,
    northing: 5658597,
  },
  {
    id: "33000742",
    name: "Helmholtzstraße",
    easting: 4621087,
    northing: 5655922,
  },
];

function loadJson(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) || fallback;
  } catch (_e) {
    return fallback;
  }
}

function saveJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (_e) {}
}

function sendStops(nearby, gk) {
  lastStopsCtx = { nearby: nearby, gk: gk };
  var merged = favorites.merge(loadJson("favorites", []), nearby, gk);
  merged.slice(0, 10).forEach(function (s) {
    knownStops[s.id] = s;
  });
  send([protocol.stopsMessage(merged, 10)]);
}

function sendFallbackStops() {
  FALLBACK_STOPS.forEach(function (s) {
    knownStops[s.id] = s;
  });
  sendStops(FALLBACK_STOPS, null);
}

function pump() {
  if (sending || !queue.length) return;
  sending = true;
  var msg = queue.shift();
  Pebble.sendAppMessage(
    msg,
    function () {
      sending = false;
      pump();
    },
    function () {
      // One retry, then drop the message rather than stalling the queue.
      Pebble.sendAppMessage(
        msg,
        function () {},
        function () {}
      );
      sending = false;
      pump();
    }
  );
}

function send(msgs) {
  queue = queue.concat(msgs);
  pump();
}

function sendError(err, ref) {
  send([protocol.errorMessage(err, ref)]);
}

function sendDepartures(stopid) {
  // over-fetch: grouping by line+direction collapses many raw departures
  http.postJson(dm.request(stopid, { limit: 60 }), function (err, json) {
    if (err) return sendError(err);
    var board;
    try {
      board = dm.parse(json);
    } catch (e) {
      return sendError(e);
    }
    lastBoard = {
      stopid: String(stopid),
      stop: board.stop,
      departures: board.departures,
    };
    var reminded = updateReminders(lastBoard);
    send([
      protocol.boardMessage(board, stopid, 15, function (d) {
        return reminded.indexOf(d) >= 0;
      }),
    ]);

    var previous = loadJson("lastStop", null);
    var known = knownStops[stopid];
    var entry = { id: String(stopid), name: board.stop };
    if (known) {
      entry.easting = known.easting;
      entry.northing = known.northing;
    } else if (previous && previous.id === String(stopid)) {
      entry.easting = previous.easting;
      entry.northing = previous.northing;
    }
    saveJson("lastStop", entry);
  });
}

function sendNearby(gk) {
  var url = pointfinder.nearbyUrlGk(gk);
  http.getJson(url, function (err, json) {
    if (err) return sendError(err);
    var stops;
    try {
      stops = pointfinder.stops(pointfinder.parse(json));
    } catch (e) {
      return sendError(e);
    }
    sendStops(stops, gk);
  });
}

// Rough bounding box of the VVO service area (greater Dresden / Upper Elbe);
// coord queries outside it only produce ServiceErrors.
function inServiceArea(lon, lat) {
  return lon > 12.6 && lon < 14.9 && lat > 50.5 && lat < 51.8;
}

function getLocation(cb) {
  if (!navigator.geolocation) return cb(null);
  navigator.geolocation.getCurrentPosition(
    function (pos) {
      var lon = pos.coords.longitude;
      var lat = pos.coords.latitude;
      cb(inServiceArea(lon, lat) ? gk4.wgs84ToGk4(lon, lat) : null);
    },
    function () {
      cb(null);
    },
    { timeout: 6000, maximumAge: 60000 }
  );
}

function smartEntry() {
  var last = loadJson("lastStop", null);
  getLocation(function (gk) {
    if (gk && last && last.easting) {
      var dx = gk.easting - last.easting;
      var dy = gk.northing - last.northing;
      if (dx * dx + dy * dy < 500 * 500) return sendDepartures(last.id);
    }
    if (gk) return sendNearby(gk);
    if (last) return sendDepartures(last.id);
    sendDepartures(DEFAULT_STOP.id);
  });
}

function toggleFavorite(stopid) {
  var stop = knownStops[stopid];
  if (!stop) return;
  saveJson("favorites", favorites.toggle(loadJson("favorites", []), stop));
  sendStops(lastStopsCtx.nearby, lastStopsCtx.gk);
}

// A followed run has no id of its own: the tripid names the line's course
// and /dm/trip matches "next realtime departure at stopid >= time". Future
// departure times jitter with realtime updates (a run turning up a minute
// early makes yesterday's token suddenly match the line's NEXT run), but
// past ones are frozen forever. So every refresh sends the same query —
// the boarding stop, with a token safely before the followed departure —
// and each response is verified against the departure's immutable
// scheduled time so another run of the course is never shown.
var tripRuns = {};
var TRIP_MARGIN_MS = 90000;

function followedRun(ref) {
  var run = tripRuns[ref];
  if (run) return run;
  var d = lastBoard && protocol.findDeparture(lastBoard.departures, ref);
  if (!d) return null;
  run = {
    tripid: d.id,
    stopid: lastBoard.stopid,
    // stays as it was for the query, `live` follows the realtime
    when: d.when,
    live: d.when,
    scheduled: d.scheduled || d.when,
    line: d.line,
    direction: d.direction,
    stop: lastBoard.stop,
  };
  tripRuns = {}; // one followed trip at a time
  tripRuns[ref] = run;
  return run;
}

function sendTrip(ref) {
  var run = followedRun(ref);
  if (!run) return sendError({ code: protocol.ERR.NO_TRIP }, ref);
  // .NET time token reconstructed from millis; the API ignores the offset
  var time = "/Date(" + (run.when - TRIP_MARGIN_MS) + "-0000)/";
  http.postJson(
    trip.request(run.tripid, time, run.stopid),
    function (err, json) {
      if (err) return sendError(err, ref);
      var stops;
      try {
        stops = trip.parse(json);
      } catch (e) {
        return sendError(e, ref);
      }
      var boarding = protocol.markBoarding(stops, run.stopid, run.scheduled);
      if (boarding < 0) {
        // wrong run answered (e.g. the previous one running very late);
        // the watch keeps its current view on refresh errors
        return sendError({ code: protocol.ERR.NO_TRIP }, ref);
      }
      run.live = stops[boarding].when;
      updateReminder(run, run.live, stops[boarding].cancelled);
      send([
        protocol.tripMessage(
          stops,
          40,
          ref,
          leadFor(run),
          loadJson("leads", {})[run.stopid] || DEFAULT_LEAD
        ),
      ]);
    }
  );
}

// --- reminders ---------------------------------------------------------------

var DEFAULT_LEAD = 5;

function leadFor(run) {
  var reminder = reminders.find(loadJson("reminders", []), run);
  return reminder ? reminder.lead : 0;
}

function pinsAllowed(cb) {
  if (!Pebble.insertTimelinePin) return cb(false);
  // phone apps without permissions don't have the query either
  if (!Pebble.permissions) return cb(true);
  Pebble.permissions.query("Timeline").then(
    function (state) {
      cb(state === "granted");
    },
    function () {
      cb(true);
    }
  );
}

function clearReminder(departure) {
  var list = loadJson("reminders", []);
  var reminder = reminders.find(list, departure);
  if (!reminder) return;
  Pebble.deleteTimelinePin(reminder.id);
  saveJson("reminders", reminders.remove(list, departure));
}

function setReminder(ref, lead) {
  var run = followedRun(ref);
  function answer(err) {
    send([protocol.reminderMessage(ref, lead, err)]);
  }
  if (!run) return answer({ code: protocol.ERR.NO_TRIP });
  pinsAllowed(function (allowed) {
    // waits for the permission as well, or it could overtake an earlier set
    if (!lead) {
      clearReminder(run);
      return answer();
    }
    var list = loadJson("reminders", []);
    var existing = reminders.find(list, run);
    var reminder = {
      id: existing ? existing.id : "departure-" + Date.now(),
      stopid: run.stopid,
      tripid: run.tripid,
      scheduled: run.scheduled,
      when: run.live,
      lead: lead,
      line: run.line,
      direction: run.direction,
      stop: run.stop,
    };
    // when it isn't allowed the phone app drops the pin, but asks the user
    if (Pebble.insertTimelinePin)
      Pebble.insertTimelinePin(reminders.pin(reminder, Date.now()));
    if (!allowed) return answer({ code: protocol.ERR.NO_TIMELINE });
    saveJson("reminders", reminders.save(list, reminder, Date.now()));
    var leads = loadJson("leads", {});
    leads[run.stopid] = lead;
    saveJson("leads", leads);
    answer();
  });
}

// Updates the reminders from a new board and returns the departures that have
// one and are still to come.
function updateReminders(board) {
  function departureOf(r) {
    if (r.stopid !== board.stopid) return null;
    return board.departures.filter(function (d) {
      return d.id === r.tripid && (d.scheduled || d.when) === r.scheduled;
    })[0];
  }
  loadJson("reminders", []).forEach(function (r) {
    var d = departureOf(r);
    if (d) updateReminder(r, d.when, d.cancelled);
  });
  return loadJson("reminders", [])
    .map(departureOf)
    .filter(function (d) {
      return d && d.when > Date.now();
    });
}

// Keeps a reminder in step with the realtime, which only works while the app
// is open.
function updateReminder(departure, when, cancelled) {
  var now = Date.now();
  var list = loadJson("reminders", []);
  var reminder = reminders.find(list, departure);
  if (!reminder) return;
  if (cancelled) return clearReminder(departure);
  if (reminders.hasFired(reminder, now)) return;
  if (when <= now) return clearReminder(departure);
  if (when === reminder.when) return;
  var moved = reminders.reschedule(reminder, when);
  Pebble.insertTimelinePin(reminders.pin(moved, now));
  saveJson("reminders", reminders.save(list, moved, now));
}

// The phone ACKs AppMessages at the transport layer before this JS is even
// running, so anything the watch sends in that window is silently dropped.
// The watch therefore holds its commands until it hears READY. Announce on
// both pkjs ready and on request, so the handshake survives either side
// launching first.
function announceReady() {
  Pebble.sendAppMessage(
    { READY: 1 },
    function () {},
    function () {}
  );
}

Pebble.addEventListener("ready", function () {
  announceReady();
});

Pebble.addEventListener("appmessage", function (e) {
  var p = e.payload;
  if (p.READY !== undefined) {
    announceReady();
    return;
  }
  switch (p.CMD) {
    case protocol.CMD.GET_DEPARTURES:
      sendDepartures(String(p.STOP_ID));
      break;
    case protocol.CMD.GET_NEARBY:
      getLocation(function (gk) {
        if (gk) sendNearby(gk);
        else sendFallbackStops();
      });
      break;
    case protocol.CMD.INIT:
      smartEntry();
      break;
    case protocol.CMD.GET_TRIP:
      sendTrip(String(p.TRIP_REF));
      break;
    case protocol.CMD.SET_REMINDER:
      setReminder(String(p.TRIP_REF), p.REMINDER);
      break;
    case protocol.CMD.TOGGLE_FAV:
      toggleFavorite(String(p.STOP_ID));
      break;
  }
});

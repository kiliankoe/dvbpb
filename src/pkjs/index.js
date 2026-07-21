var http = require('./http');
var protocol = require('./protocol');
var dm = require('./vvo/dm');
var pointfinder = require('./vvo/pointfinder');
var trip = require('./vvo/trip');
var gk4 = require('./vvo/gk4');

// One message in flight at a time; AppMessage has no queue on the phone side.
var queue = [];
var sending = false;

// Stop coordinates from the last nearby lookup, so a later stop selection can
// be persisted with coords for the smart-entry distance check.
var knownStops = {};

// The last board sent to the watch; trip requests reference its rows by index
// so no trip ids or time tokens have to cross the Bluetooth link.
var lastBoard = null;

// When there's no usable location and no history, show a central hub rather
// than an error (also what the emulator lands on, its GeoIP location being
// outside the VVO area).
var DEFAULT_STOP = { id: '33000028', name: 'Hauptbahnhof', easting: 4621731, northing: 5657519 };
knownStops[DEFAULT_STOP.id] = DEFAULT_STOP;

// Central stops offered when the stop list is opened without a usable
// location (e.g. the emulator), instead of a dead-end error. No distances —
// there's nothing to measure from.
var FALLBACK_STOPS = [
  DEFAULT_STOP,
  { id: '33000013', name: 'Albertplatz', easting: 4622549, northing: 5660141 },
  { id: '33000037', name: 'Postplatz', easting: 4621656, northing: 5658731 },
  { id: '33000005', name: 'Pirnaischer Platz', easting: 4622394, northing: 5658597 },
  { id: '33000742', name: 'Helmholtzstraße', easting: 4621087, northing: 5655922 },
];

function sendFallbackStops() {
  FALLBACK_STOPS.forEach(function (s) { knownStops[s.id] = s; });
  send([protocol.stopsMessage(FALLBACK_STOPS, FALLBACK_STOPS.length)]);
}

function pump() {
  if (sending || !queue.length) return;
  sending = true;
  var msg = queue.shift();
  Pebble.sendAppMessage(
    msg,
    function () { sending = false; pump(); },
    function () {
      // One retry, then drop the message rather than stalling the queue.
      Pebble.sendAppMessage(msg, function () {}, function () {});
      sending = false;
      pump();
    }
  );
}

function send(msgs) {
  queue = queue.concat(msgs);
  pump();
}

function sendError(err) {
  send([protocol.errorMessage(err)]);
}

function loadLastStop() {
  try {
    return JSON.parse(localStorage.getItem('lastStop'));
  } catch (e) {
    return null;
  }
}

function saveLastStop(stop) {
  try {
    localStorage.setItem('lastStop', JSON.stringify(stop));
  } catch (e) {}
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
    // trip requests reference groups by index; remember each group's next
    // departure as its representative
    lastBoard = {
      stopid: String(stopid),
      firsts: protocol.groupDepartures(board.departures, 1).slice(0, 15)
        .map(function (g) { return g.departures[0]; }),
    };
    send([protocol.boardMessage(board, stopid, 15)]);

    var previous = loadLastStop();
    var known = knownStops[stopid];
    var entry = { id: String(stopid), name: board.stop };
    if (known) {
      entry.easting = known.easting;
      entry.northing = known.northing;
    } else if (previous && previous.id === String(stopid)) {
      entry.easting = previous.easting;
      entry.northing = previous.northing;
    }
    saveLastStop(entry);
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
    stops.slice(0, 10).forEach(function (s) { knownStops[s.id] = s; });
    send([protocol.stopsMessage(stops, 10)]);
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
    function () { cb(null); },
    { timeout: 6000, maximumAge: 60000 }
  );
}

function smartEntry() {
  var last = loadLastStop();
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

function sendTrip(seq) {
  var d = lastBoard && lastBoard.firsts[seq];
  if (!d) return sendError(new Error('Fahrt unbekannt'));
  // reconstruct the .NET time token; the API only cares about the millis
  var time = '/Date(' + d.when + '-0000)/';
  http.postJson(trip.request(d.id, time, lastBoard.stopid), function (err, json) {
    if (err) return sendError(err);
    var stops;
    try {
      stops = trip.parse(json);
    } catch (e) {
      return sendError(e);
    }
    send([protocol.tripMessage(stops, 20)]);
  });
}

// The Alloy runtime blocks watch-side write() until the phone answers its
// ready message (key 15025). Announce on both pkjs ready and on request, so
// the handshake survives either side launching first.
var ALLOY_READY_KEY = '15025';

function announceReady() {
  var msg = {};
  msg[ALLOY_READY_KEY] = 1;
  Pebble.sendAppMessage(msg, function () {}, function () {});
}

Pebble.addEventListener('ready', function () {
  announceReady();
});

Pebble.addEventListener('appmessage', function (e) {
  var p = e.payload;
  if (p[ALLOY_READY_KEY] !== undefined) {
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
      sendTrip(p.SEQ);
      break;
  }
});

var http = require('./http');
var protocol = require('./protocol');
var favorites = require('./favorites');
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

function loadFavorites() {
  try {
    return JSON.parse(localStorage.getItem('favorites')) || [];
  } catch (e) {
    return [];
  }
}

function saveFavorites(favs) {
  try {
    localStorage.setItem('favorites', JSON.stringify(favs));
  } catch (e) {}
}

function sendStops(nearby, gk) {
  lastStopsCtx = { nearby: nearby, gk: gk };
  var merged = favorites.merge(loadFavorites(), nearby, gk);
  merged.slice(0, 10).forEach(function (s) { knownStops[s.id] = s; });
  send([protocol.stopsMessage(merged, 10)]);
}

function sendFallbackStops() {
  FALLBACK_STOPS.forEach(function (s) { knownStops[s.id] = s; });
  sendStops(FALLBACK_STOPS, null);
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
    lastBoard = { stopid: String(stopid), departures: board.departures };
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

function toggleFavorite(stopid) {
  var stop = knownStops[stopid];
  if (!stop) return;
  saveFavorites(favorites.toggle(loadFavorites(), stop));
  sendStops(lastStopsCtx.nearby, lastStopsCtx.gk);
}

// Freshest realtime of the followed run at our stop, keyed by its watch-side
// ref: a (tripid, time) query with a stale time can drift to the line's NEXT
// run, so refreshes re-query with the time the API itself last reported.
var tripTimes = {};

function sendTrip(ref) {
  var d = lastBoard && protocol.findDeparture(lastBoard.departures, ref);
  if (!d) return sendError({ code: protocol.ERR.NO_TRIP });
  // .NET time token reconstructed from millis; the API ignores the offset
  var time = tripTimes[ref] || '/Date(' + d.when + '-0000)/';
  http.postJson(trip.request(d.id, time, lastBoard.stopid), function (err, json) {
    if (err) return sendError(err);
    var stops;
    try {
      stops = trip.parse(json);
    } catch (e) {
      return sendError(e);
    }
    for (var i = 0; i < stops.length; i++) {
      if (stops[i].position === 'Current' && stops[i].when) {
        tripTimes = {};
        tripTimes[ref] = '/Date(' + stops[i].when + '-0000)/';
        break;
      }
    }
    send([protocol.tripMessage(stops, 40)]);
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
      sendTrip(String(p.TRIP_REF));
      break;
    case protocol.CMD.TOGGLE_FAV:
      toggleFavorite(String(p.STOP_ID));
      break;
  }
});

// Wire protocol between pkjs and the watch. Each response is a SINGLE
// AppMessage with rows packed into one delimited string: only one message is
// in flight at a time and each round trip is slow, so sending a whole board
// or trip in one go beats a message per row.

// ASCII record/unit/group separators — they can't appear in stop or line
// names. TS separates the departure times within one grouped row.
var RS = "\x1e";
var US = "\x1f";
var TS = "\x1d";

var MSG = {
  BOARD: 1,
  STOPS: 3,
  TRIP: 5,
  REMINDER: 7,
  ERROR: 9,
};

var CMD = {
  GET_DEPARTURES: 1,
  GET_NEARBY: 2,
  INIT: 3,
  GET_TRIP: 4,
  TOGGLE_FAV: 5,
  SET_REMINDER: 6,
};

// trip stop positions on the wire
var POS = {
  PREVIOUS: 0,
  CURRENT: 1,
  UPCOMING: 2,
};

var FLAG = {
  CANCELLED: 1,
  DELAYED: 2,
  REMINDER: 16,
};

// Occupancy rides in the flag bits between DELAYED and REMINDER, ordered by how
// full the vehicle is; 0 means unknown (dm.js already nulls the API's
// "Unknown").
var OCC = { SHIFT: 2, MASK: 3 };
var OCC_CODES = { ManySeats: 1, FewSeats: 2, StandingOnly: 3 };

// Errors cross the wire as codes; the watch owns the (localized) texts —
// keep in sync with the table in src/c/strings.c.
var ERR = {
  SERVER: 1,
  NETWORK: 2,
  TIMEOUT: 3,
  NO_TRIP: 4,
  NO_TIMELINE: 5,
};

// Wire-size guards only — the watch fits text to the actual row width.
// Line names run up to train identifiers like "ICE 1653" or "NJ 40233".
var MAX_LINE_LENGTH = 8;
var MAX_DIRECTION_LENGTH = 32;

var MOT_CODES = {
  Tram: 1,
  CityBus: 2,
  IntercityBus: 3,
  SuburbanRailway: 4,
  Train: 5,
  Cableway: 6,
  Ferry: 7,
  HailedSharedTaxi: 8,
  PlusBus: 9,
};

function motCode(mot) {
  return MOT_CODES[mot] || 0;
}

function truncate(s, max) {
  s = s || "";
  return s.length > max ? s.slice(0, max - 1) + "…" : s;
}

// An app for Dresden doesn't need to say "Dresden" on every stop; other
// places keep their prefix — being out of town is worth knowing.
function stripCity(s) {
  return (s || "").replace(/^(Dresden|DD) /, "");
}

// Departures that share line and direction collapse into one board row with
// a list of upcoming times, both ordered soonest first. One with a reminder
// takes the last place rather than being cut off.
function groupDepartures(departures, maxTimes, hasReminder) {
  var groups = [];
  var byKey = {};
  // the feed is ordered by scheduled time, but the shown times are realtime,
  // so delayed vehicles would otherwise sort ahead of punctual ones
  var soonestFirst = departures.slice().sort(function (a, b) {
    return a.when - b.when;
  });
  soonestFirst.forEach(function (d) {
    var key = d.line + "\x00" + d.direction;
    var g = byKey[key];
    if (!g) {
      g = { line: d.line, direction: d.direction, mot: d.mot, departures: [] };
      byKey[key] = g;
      groups.push(g);
    }
    if (g.departures.length < maxTimes) g.departures.push(d);
    else if (hasReminder && hasReminder(d)) g.departures[maxTimes - 1] = d;
  });
  return groups;
}

// `hasReminder` tells whether a departure has a reminder. Its group goes to the
// top, or it could drop off the board once the sooner departures have left.
function boardMessage(board, stopid, limit, hasReminder) {
  hasReminder =
    hasReminder ||
    function () {
      return false;
    };
  var groups = groupDepartures(board.departures, 4, hasReminder);
  function isPinned(g) {
    return g.departures.some(hasReminder);
  }
  var rows = groups
    .filter(isPinned)
    .concat(
      groups.filter(function (g) {
        return !isPinned(g);
      })
    )
    .slice(0, limit)
    .map(function (g) {
      var times = g.departures.map(function (d) {
        var flags = 0;
        if (d.cancelled) flags |= FLAG.CANCELLED;
        if (d.delayMinutes > 0) flags |= FLAG.DELAYED;
        if (hasReminder(d)) flags |= FLAG.REMINDER;
        flags |= (OCC_CODES[d.occupancy] || 0) << OCC.SHIFT;
        // epoch seconds so the watch owns the countdown (and it fits an
        // int32). The countdown is already realtime; the delay lets the watch
        // tell the scheduled time, which identifies a departure.
        var when = Math.round(d.when / 1000);
        var delay = d.scheduled ? when - Math.round(d.scheduled / 1000) : 0;
        return when + ":" + flags + (delay ? ":" + delay : "");
      });
      return [
        truncate(g.line, MAX_LINE_LENGTH),
        truncate(stripCity(g.direction), MAX_DIRECTION_LENGTH),
        motCode(g.mot),
        times.join(TS),
      ].join(US);
    });
  return {
    MSG_TYPE: MSG.BOARD,
    STOP_ID: String(stopid),
    STOP_NAME: truncate(board.stop, 24),
    TOTAL: rows.length,
    ROWS: rows.join(RS),
  };
}

function stopsMessage(stops, limit) {
  var rows = stops.slice(0, limit).map(function (s) {
    return [
      String(s.id),
      truncate(s.name, 22),
      s.distance == null ? "" : s.distance,
      s.fav ? "1" : "",
    ].join(US);
  });
  return {
    MSG_TYPE: MSG.STOPS,
    TOTAL: rows.length,
    ROWS: rows.join(RS),
  };
}

// `ref` is the watch's own request reference, sent back so it can tell a late
// answer for an earlier departure from the one it is waiting for. `lead` is how
// many minutes ahead a reminder is set, 0 for none, and `lastLead` the one last
// used at this stop.
function tripMessage(stops, limit, ref, lead, lastLead) {
  // the whole run, start to terminus — the watch colors the string up to
  // the vehicle. If it doesn't fit, drop the oldest history first, but
  // never the requested stop ("Current").
  var currentIdx = -1;
  stops.forEach(function (s, i) {
    if (s.position === "Current") currentIdx = i;
  });
  var start = Math.max(0, stops.length - limit);
  if (currentIdx >= 0) start = Math.min(start, Math.max(0, currentIdx - 2));
  var rows = stops.slice(start, start + limit).map(function (s) {
    var pos =
      s.position === "Current"
        ? POS.CURRENT
        : s.position === "Previous"
          ? POS.PREVIOUS
          : POS.UPCOMING;
    var flags = 0;
    if (s.cancelled) flags |= FLAG.CANCELLED;
    return [
      // wire-size guard only; the watch fits names to the actual row width
      truncate(stripCity(s.name), 40),
      Math.round(s.when / 1000),
      pos,
      flags,
    ].join(US);
  });
  return {
    MSG_TYPE: MSG.TRIP,
    TRIP_REF: ref,
    REMINDER: lead,
    LAST_LEAD: lastLead,
    TOTAL: rows.length,
    ROWS: rows.join(RS),
  };
}

// A trip ref from the watch is line US direction US epoch-seconds, built from
// wire-truncated board data — compare against the same truncation. The time
// may have drifted (realtime updates since the board was sent), so among
// line+direction matches the nearest departure wins.
function findDeparture(departures, ref) {
  var f = ref.split(US);
  var line = f[0];
  var direction = f[1];
  var when = parseInt(f[2], 10) * 1000;
  var best = null;
  var bestDiff = Infinity;
  departures.forEach(function (d) {
    if (truncate(d.line, MAX_LINE_LENGTH) !== line) return;
    // the ref's direction went through the same strip+truncate on its way out
    if (truncate(stripCity(d.direction), MAX_DIRECTION_LENGTH) !== direction)
      return;
    var diff = Math.abs(d.when - when);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = d;
    }
  });
  return best;
}

// Mark positions relative to the boarding stop, identified by its immutable
// SCHEDULED time (loop runs serve a stop twice, and a response can even be
// a different run of the course — see sendTrip in index.js). Returns the
// boarding stop's index, or -1 when this response is not the followed run;
// positions are then left untouched so a wrong run is detectable.
function markBoarding(stops, stopid, scheduledMs) {
  var idx = -1;
  var best = 60000; // more than a minute off means another run
  stops.forEach(function (s, i) {
    if (String(s.id) !== String(stopid)) return;
    var diff = Math.abs((s.scheduled || s.when) - scheduledMs);
    if (diff < best) {
      best = diff;
      idx = i;
    }
  });
  if (idx < 0) return -1;
  stops.forEach(function (s, i) {
    s.position = i < idx ? "Previous" : i === idx ? "Current" : "Upcoming";
  });
  return idx;
}

// `ref` only for errors that answer a trip request, see tripMessage
function errorMessage(err, ref) {
  // uncoded errors are parse failures and API-level ServiceErrors
  var msg = { MSG_TYPE: MSG.ERROR, ERROR: (err && err.code) || ERR.SERVER };
  if (ref !== undefined) msg.TRIP_REF = ref;
  return msg;
}

// Confirms the lead that was asked for, or says why it couldn't be set.
function reminderMessage(ref, lead, err) {
  var msg = { MSG_TYPE: MSG.REMINDER, TRIP_REF: ref, REMINDER: lead };
  if (err) msg.ERROR = err.code;
  return msg;
}

module.exports = {
  boardMessage: boardMessage,
  CMD: CMD,
  ERR: ERR,
  errorMessage: errorMessage,
  FLAG: FLAG,
  findDeparture: findDeparture,
  groupDepartures: groupDepartures,
  MAX_DIRECTION_LENGTH: MAX_DIRECTION_LENGTH,
  MOT_CODES: MOT_CODES,
  MSG: MSG,
  OCC: OCC,
  OCC_CODES: OCC_CODES,
  markBoarding: markBoarding,
  motCode: motCode,
  POS: POS,
  reminderMessage: reminderMessage,
  RS: RS,
  stopsMessage: stopsMessage,
  TS: TS,
  tripMessage: tripMessage,
  US: US,
};

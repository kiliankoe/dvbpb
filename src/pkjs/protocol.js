// Wire protocol between pkjs and the watch. Each response is a SINGLE
// AppMessage with rows packed into one delimited string: the Alloy runtime
// keeps only one pending inbound message, so back-to-back messages overwrite
// each other before the watch JS reads them. Buffers are 8 KB, plenty.

// ASCII record/unit separators — they can't appear in stop or line names.
var RS = '\x1e';
var US = '\x1f';

var MSG = {
  BOARD: 1,
  STOPS: 3,
  TRIP: 5,
  ERROR: 9,
};

var CMD = {
  GET_DEPARTURES: 1,
  GET_NEARBY: 2,
  INIT: 3,
  GET_TRIP: 4,
};

// trip stop positions on the wire
var POS = {
  PREVIOUS: 0,
  CURRENT: 1,
  UPCOMING: 2,
};

var FLAG = {
  CANCELLED: 1,
};

// Matches the row width the departure board can display.
var MAX_DIRECTION_LENGTH = 18;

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
  s = s || '';
  return s.length > max ? s.slice(0, max - 1) + '…' : s;
}

function boardMessage(board, stopid, limit) {
  var rows = board.departures.slice(0, limit).map(function (d) {
    var flags = 0;
    if (d.cancelled) flags |= FLAG.CANCELLED;
    return [
      truncate(d.line, 5),
      truncate(d.direction, MAX_DIRECTION_LENGTH),
      // epoch seconds so the watch owns the countdown (and it fits an int32)
      Math.round(d.when / 1000),
      d.delayMinutes,
      motCode(d.mot),
      flags,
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
    return [String(s.id), truncate(s.name, 22), s.distance].join(US);
  });
  return {
    MSG_TYPE: MSG.STOPS,
    TOTAL: rows.length,
    ROWS: rows.join(RS),
  };
}

function tripMessage(stops, limit) {
  // the board already tells you where you are — the trip view only needs the
  // current stop and what comes after it
  var currentIdx = -1;
  stops.forEach(function (s, i) {
    if (s.position === 'Current') currentIdx = i;
  });
  var remaining = currentIdx >= 0 ? stops.slice(currentIdx) : stops;
  var rows = remaining.slice(0, limit).map(function (s) {
    var pos = s.position === 'Current' ? POS.CURRENT
      : s.position === 'Previous' ? POS.PREVIOUS
      : POS.UPCOMING;
    var flags = 0;
    if (s.cancelled) flags |= FLAG.CANCELLED;
    return [
      truncate(s.name, 20),
      Math.round(s.when / 1000),
      pos,
      flags,
    ].join(US);
  });
  return {
    MSG_TYPE: MSG.TRIP,
    TOTAL: rows.length,
    ROWS: rows.join(RS),
  };
}

function errorMessage(err) {
  var reason = (err && err.message) || 'unknown error';
  return { MSG_TYPE: MSG.ERROR, ERROR: truncate(reason.replace(/^VVO /, ''), 32) };
}

module.exports = {
  MSG: MSG,
  CMD: CMD,
  FLAG: FLAG,
  MAX_DIRECTION_LENGTH: MAX_DIRECTION_LENGTH,
  POS: POS,
  RS: RS,
  US: US,
  motCode: motCode,
  boardMessage: boardMessage,
  stopsMessage: stopsMessage,
  tripMessage: tripMessage,
  errorMessage: errorMessage,
};

var assertOk = require("./assertOk").assertOk;
var dates = require("./dates");

function request(tripid, time, stopid) {
  return {
    url: "https://webapi.vvo-online.de/dm/trip",
    body: JSON.stringify({
      tripid: tripid,
      time: time,
      stopid: String(stopid),
      format: "json",
    }),
  };
}

function parseStop(s) {
  var scheduled = dates.parseDate(s.Time);
  var realtime = dates.parseDate(s.RealTime);
  return {
    id: s.Id,
    name: s.Name,
    place: s.Place || "Dresden",
    position: s.Position,
    platform: s.Platform ? s.Platform.Name : null,
    scheduled: scheduled,
    realtime: realtime,
    when: realtime !== null ? realtime : scheduled,
    state: s.State || "Unknown",
    cancelled:
      s.State === "Cancelled" || !!(s.CancelReasons && s.CancelReasons.length),
    // the API labels these Longitude/Latitude but serves GK4 metres
    easting: s.Longitude,
    northing: s.Latitude,
  };
}

function parse(json) {
  assertOk(json);
  return (json.Stops || []).map(parseStop);
}

module.exports = {
  parse: parse,
  request: request,
};

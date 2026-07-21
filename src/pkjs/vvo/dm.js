import { parseDate } from "./dates";

var BASE = "https://webapi.vvo-online.de";

function request(stopid, opts) {
  opts = opts || {};
  var body = {
    stopid: String(stopid),
    limit: opts.limit || 20,
    shorttermchanges: true,
    format: "json",
  };
  if (opts.mot) body.mot = opts.mot;
  return { url: BASE + "/dm", body: JSON.stringify(body) };
}

function assertOk(json) {
  var status = (json && json.Status) || {};
  if (status.Code !== "Ok") {
    throw new Error(
      "VVO " +
        (status.Code || "unknown error") +
        (status.Message ? ": " + status.Message : ""),
    );
  }
}

function parseDeparture(d) {
  var scheduled = parseDate(d.ScheduledTime);
  var realtime = parseDate(d.RealTime);
  var delayMinutes =
    realtime !== null && scheduled !== null
      ? Math.round((realtime - scheduled) / 60000)
      : 0;
  return {
    id: d.Id,
    line: d.LineName,
    direction: d.Direction,
    platform: d.Platform ? d.Platform.Name : null,
    mot: d.Mot,
    scheduled: scheduled,
    realtime: realtime,
    when: realtime !== null ? realtime : scheduled,
    delayMinutes: delayMinutes,
    state: d.State || "Unknown",
    cancelled:
      d.State === "Cancelled" || !!(d.CancelReasons && d.CancelReasons.length),
    occupancy: d.Occupancy && d.Occupancy !== "Unknown" ? d.Occupancy : null,
  };
}

function parse(json) {
  assertOk(json);
  return {
    stop: json.Name,
    place: json.Place,
    expires: parseDate(json.ExpirationTime),
    departures: (json.Departures || []).map(parseDeparture),
  };
}

export const request = request;
export const parse = parse;
export const assertOk = assertOk;

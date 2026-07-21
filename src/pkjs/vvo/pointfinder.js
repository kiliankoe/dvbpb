import { assertOk } from "./assertOk";
import { wgs84ToGk4 } from "./gk4";

var BASE = "https://webapi.vvo-online.de/tr/pointfinder";

function buildUrl(params) {
  var parts = [];
  for (var key in params) {
    parts.push(key + "=" + encodeURIComponent(params[key]));
  }
  return BASE + "?" + parts.join("&");
}

function searchUrl(query, opts) {
  opts = opts || {};
  return buildUrl({
    query: query,
    stopsOnly: true,
    limit: opts.limit || 12,
    format: "json",
  });
}

function nearbyUrlGk(gk, opts) {
  opts = opts || {};
  return buildUrl({
    query: "coord:" + Math.round(gk.easting) + ":" + Math.round(gk.northing),
    assignedstops: true,
    limit: opts.limit || 12,
    format: "json",
  });
}

function nearbyUrl(lon, lat, opts) {
  return nearbyUrlGk(wgs84ToGk4(lon, lat), opts);
}

// Points are pipe-delimited: id|?|city|name|northing|easting|distance|?|shortcut.
// Note northing before easting here — the reverse of the coord: query order.
function parsePoint(raw) {
  var f = raw.split("|");
  return {
    id: f[0],
    city: f[2] || "Dresden", // empty city means VVO home turf
    name: f[3],
    northing: parseInt(f[4], 10),
    easting: parseInt(f[5], 10),
    distance: parseInt(f[6], 10) || 0,
    isStop: /^\d+$/.test(f[0]),
  };
}

function parse(json) {
  assertOk(json);
  return {
    status: json.PointStatus,
    points: (json.Points || []).map(parsePoint),
  };
}

function stops(parsed) {
  return parsed.points
    .filter(function (p) {
      return p.isStop;
    })
    .sort(function (a, b) {
      return a.distance - b.distance;
    });
}

export const searchUrl = searchUrl;
export const nearbyUrl = nearbyUrl;
export const nearbyUrlGk = nearbyUrlGk;
export const parse = parse;
export const stops = stops;

const test = require("node:test");
const assert = require("node:assert/strict");

const trip = require("../src/pkjs/vvo/trip");
const fixture = require("./fixtures/trip.json");

test("request builds POST for /dm/trip", () => {
  const r = trip.request(
    "voe:23333: :R:j26",
    "/Date(1784540820000-0000)/",
    "33000028",
  );
  assert.equal(r.url, "https://webapi.vvo-online.de/dm/trip");
  assert.deepEqual(JSON.parse(r.body), {
    tripid: "voe:23333: :R:j26",
    time: "/Date(1784540820000-0000)/",
    stopid: "33000028",
    format: "json",
  });
});

test("parse normalizes the stop sequence", () => {
  const stops = trip.parse(fixture);
  assert.equal(stops.length, 23);

  const current = stops.find((s) => s.position === "Current");
  assert.equal(current.id, "33000028");
  assert.equal(current.name, "Dresden Hauptbahnhof");
  assert.equal(current.platform, "5");
  assert.equal(current.realtime, 1784540820000);
  assert.equal(current.scheduled, 1784540760000);
  assert.equal(current.when, 1784540820000);

  const first = stops[0];
  assert.equal(first.name, "Wilsdruff Markt");
  assert.equal(first.position, "Previous");
  assert.equal(first.easting, 4607930);
  assert.equal(first.northing, 5658526);

  // sequence order is preserved: Previous* Current Next/Onward*
  const currentIdx = stops.indexOf(current);
  assert.ok(stops.slice(0, currentIdx).every((s) => s.position === "Previous"));
});

test("parse throws on error status", () => {
  assert.throws(
    () => trip.parse({ Status: { Code: "ServiceError" } }),
    /ServiceError/,
  );
});

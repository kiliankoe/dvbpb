const test = require("node:test");
const assert = require("node:assert/strict");

const pointfinder = require("../src/pkjs/vvo/pointfinder");
const searchFixture = require("./fixtures/pointfinder_search.json");
const coordFixture = require("./fixtures/pointfinder_coord.json");

test("nearbyUrlGk builds an integer-metre coord query", () => {
  const url = pointfinder.nearbyUrlGk({
    easting: 4621044.4,
    northing: 5655930.5,
  });
  assert.ok(url.startsWith("https://webapi.vvo-online.de/tr/pointfinder?"));
  assert.match(url, /query=coord%3A4621044%3A5655931/);
  assert.match(url, /assignedstops=true/);
  assert.match(url, /limit=12/);
  assert.match(url, /format=json/);
});

test("parse splits stop points", () => {
  const result = pointfinder.parse(searchFixture);
  assert.equal(result.status, "List");
  const postplatz = result.points[0];
  assert.equal(postplatz.id, "33000037");
  assert.equal(postplatz.name, "Postplatz");
  assert.equal(postplatz.city, "Dresden"); // empty city means Dresden
  assert.equal(postplatz.easting, 4621656);
  assert.equal(postplatz.northing, 5658731);
  assert.equal(postplatz.distance, 0);
  assert.equal(postplatz.isStop, true);

  const bautzen = result.points.find((p) => p.city === "Bautzen");
  assert.ok(bautzen);
});

test("parse flags non-stop points from a coord lookup", () => {
  const result = pointfinder.parse(coordFixture);
  assert.equal(result.status, "Identified");
  assert.equal(result.points[0].isStop, false); // reverse-geocoded address

  const helmholtz = result.points[1];
  assert.equal(helmholtz.name, "Helmholtzstraße");
  assert.equal(helmholtz.isStop, true);
  assert.equal(helmholtz.distance, 25);
});

test("stops filters and sorts by distance", () => {
  const stops = pointfinder.stops(pointfinder.parse(coordFixture));
  assert.ok(stops.length >= 4);
  assert.equal(stops[0].name, "Helmholtzstraße");
  for (let i = 1; i < stops.length; i++) {
    assert.ok(stops[i].distance >= stops[i - 1].distance);
    assert.ok(stops[i].isStop);
  }
});

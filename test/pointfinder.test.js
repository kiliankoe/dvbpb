const test = require("node:test");
const assert = require("node:assert/strict");

const pointfinder = require("../src/pkjs/vvo/pointfinder");
const searchFixture = require("./fixtures/pointfinder_search.json");
const coordFixture = require("./fixtures/pointfinder_coord.json");

test("searchUrl builds a stop search", () => {
  const url = pointfinder.searchUrl("postplatz", { limit: 8 });
  assert.ok(url.startsWith("https://webapi.vvo-online.de/tr/pointfinder?"));
  assert.match(url, /query=postplatz/);
  assert.match(url, /stopsOnly=true/);
  assert.match(url, /limit=8/);
  assert.match(url, /format=json/);
});

test("searchUrl encodes the query", () => {
  assert.match(
    pointfinder.searchUrl("nöthnitzer straße"),
    /query=n%C3%B6thnitzer%20stra%C3%9Fe/,
  );
});

test("nearbyUrl converts WGS84 to a GK4 coord query", () => {
  const url = pointfinder.nearbyUrl(13.7238298, 51.0258031);
  // easting:northing, integer metres (Helmholtzstraße is at 4621044:5655930)
  assert.match(url, /query=coord%3A46210\d\d%3A56559\d\d/);
  assert.match(url, /assignedstops=true/);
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

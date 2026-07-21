const test = require("node:test");
const assert = require("node:assert/strict");

const { wgs84ToGk4, gk4ToWgs84 } = require("../src/pkjs/vvo/gk4");

// Reference values from PROJ cs2cs, EPSG:4326 <-> EPSG:31468.
const PAIRS = [
  { lon: 13.7331, lat: 51.0503, easting: 4621630.19, northing: 5658670.27 },
  { lon: 13.7265, lat: 51.0271, easting: 4621227.94, northing: 5656078.65 },
  // Helmholtzstraße and Postplatz stops as returned by the VVO pointfinder
  { lon: 13.7238298, lat: 51.0258031, easting: 4621044, northing: 5655930 },
  { lon: 13.7334883, lat: 51.0508402, easting: 4621656, northing: 5658731 },
];

test("wgs84ToGk4 matches PROJ within 1 m", () => {
  for (const p of PAIRS) {
    const { easting, northing } = wgs84ToGk4(p.lon, p.lat);
    assert.ok(
      Math.abs(easting - p.easting) < 1,
      `easting ${easting} vs ${p.easting}`,
    );
    assert.ok(
      Math.abs(northing - p.northing) < 1,
      `northing ${northing} vs ${p.northing}`,
    );
  }
});

test("gk4ToWgs84 matches PROJ within ~1 m", () => {
  for (const p of PAIRS) {
    const { lon, lat } = gk4ToWgs84(p.easting, p.northing);
    assert.ok(Math.abs(lon - p.lon) < 1.5e-5, `lon ${lon} vs ${p.lon}`);
    assert.ok(Math.abs(lat - p.lat) < 1e-5, `lat ${lat} vs ${p.lat}`);
  }
});

test("round trip is stable within ~10 cm", () => {
  // The Helmert inverse negates the forward parameters, which is a cm-level
  // approximation — plenty for stop distances.
  const { easting, northing } = wgs84ToGk4(13.7331, 51.0503);
  const { lon, lat } = gk4ToWgs84(easting, northing);
  assert.ok(Math.abs(lon - 13.7331) < 1e-6);
  assert.ok(Math.abs(lat - 51.0503) < 1e-6);
});

// WGS84 <-> Gauss-Krüger zone 4 (EPSG:31468), the coordinate system the VVO
// pointfinder speaks. Bessel 1841 ellipsoid on the Potsdam datum, so a Helmert
// datum shift is required on top of the transverse Mercator projection —
// skipping it would be ~100 m off in Dresden.

var WGS84 = { a: 6378137, f: 1 / 298.257223563 };
var BESSEL = { a: 6377397.155, f: 1 / 299.1528128 };

// proj4 +datum=potsdam (position-vector convention, local -> WGS84)
var HELMERT = {
  tx: 598.1,
  ty: 73.7,
  tz: 418.2,
  rx: 0.202,
  ry: 0.045,
  rz: -2.455, // arc seconds
  s: 6.7, // ppm
};

var LON0 = (12 * Math.PI) / 180; // central meridian of zone 4
var FALSE_EASTING = 4500000;

function geodeticToEcef(ell, lon, lat) {
  var e2 = ell.f * (2 - ell.f);
  var sinLat = Math.sin(lat);
  var n = ell.a / Math.sqrt(1 - e2 * sinLat * sinLat);
  return {
    x: n * Math.cos(lat) * Math.cos(lon),
    y: n * Math.cos(lat) * Math.sin(lon),
    z: n * (1 - e2) * sinLat,
  };
}

function ecefToGeodetic(ell, p) {
  var e2 = ell.f * (2 - ell.f);
  var r = Math.sqrt(p.x * p.x + p.y * p.y);
  var lat = Math.atan2(p.z, r * (1 - e2));
  for (var i = 0; i < 6; i++) {
    var sinLat = Math.sin(lat);
    var n = ell.a / Math.sqrt(1 - e2 * sinLat * sinLat);
    lat = Math.atan2(p.z + e2 * n * sinLat, r);
  }
  return { lon: Math.atan2(p.y, p.x), lat: lat };
}

var ARCSEC = Math.PI / (180 * 3600);

function helmert(p, sign) {
  var rx = sign * HELMERT.rx * ARCSEC;
  var ry = sign * HELMERT.ry * ARCSEC;
  var rz = sign * HELMERT.rz * ARCSEC;
  var m = 1 + sign * HELMERT.s * 1e-6;
  return {
    x: sign * HELMERT.tx + m * (p.x - rz * p.y + ry * p.z),
    y: sign * HELMERT.ty + m * (rz * p.x + p.y - rx * p.z),
    z: sign * HELMERT.tz + m * (-ry * p.x + rx * p.y + p.z),
  };
}

// Snyder's transverse Mercator series; Dresden is <2° from the central
// meridian, well within their accuracy.
function tmForward(ell, lon, lat) {
  var f = ell.f,
    a = ell.a;
  var e2 = f * (2 - f);
  var ep2 = e2 / (1 - e2);
  var sinLat = Math.sin(lat),
    cosLat = Math.cos(lat);
  var n = a / Math.sqrt(1 - e2 * sinLat * sinLat);
  var t = Math.tan(lat),
    t2 = t * t;
  var c = ep2 * cosLat * cosLat;
  var A = (lon - LON0) * cosLat;

  var m =
    a *
    ((1 - e2 / 4 - (3 * e2 * e2) / 64 - (5 * e2 * e2 * e2) / 256) * lat -
      ((3 * e2) / 8 + (3 * e2 * e2) / 32 + (45 * e2 * e2 * e2) / 1024) *
        Math.sin(2 * lat) +
      ((15 * e2 * e2) / 256 + (45 * e2 * e2 * e2) / 1024) * Math.sin(4 * lat) -
      ((35 * e2 * e2 * e2) / 3072) * Math.sin(6 * lat));

  var A2 = A * A,
    A3 = A2 * A,
    A4 = A3 * A,
    A5 = A4 * A,
    A6 = A5 * A;
  return {
    easting:
      FALSE_EASTING +
      n *
        (A +
          ((1 - t2 + c) * A3) / 6 +
          ((5 - 18 * t2 + t2 * t2 + 72 * c - 58 * ep2) * A5) / 120),
    northing:
      m +
      n *
        t *
        (A2 / 2 +
          ((5 - t2 + 9 * c + 4 * c * c) * A4) / 24 +
          ((61 - 58 * t2 + t2 * t2 + 600 * c - 330 * ep2) * A6) / 720),
  };
}

function tmInverse(ell, easting, northing) {
  var f = ell.f,
    a = ell.a;
  var e2 = f * (2 - f);
  var ep2 = e2 / (1 - e2);
  var e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));

  var mu =
    northing /
    (a * (1 - e2 / 4 - (3 * e2 * e2) / 64 - (5 * e2 * e2 * e2) / 256));
  var lat1 =
    mu +
    ((3 * e1) / 2 - (27 * Math.pow(e1, 3)) / 32) * Math.sin(2 * mu) +
    ((21 * e1 * e1) / 16 - (55 * Math.pow(e1, 4)) / 32) * Math.sin(4 * mu) +
    ((151 * Math.pow(e1, 3)) / 96) * Math.sin(6 * mu) +
    ((1097 * Math.pow(e1, 4)) / 512) * Math.sin(8 * mu);

  var sinLat = Math.sin(lat1);
  var c1 = ep2 * Math.cos(lat1) * Math.cos(lat1);
  var t1 = Math.tan(lat1),
    t12 = t1 * t1;
  var n1 = a / Math.sqrt(1 - e2 * sinLat * sinLat);
  var r1 = (a * (1 - e2)) / Math.pow(1 - e2 * sinLat * sinLat, 1.5);
  var d = (easting - FALSE_EASTING) / n1;
  var d2 = d * d,
    d3 = d2 * d,
    d4 = d3 * d,
    d5 = d4 * d,
    d6 = d5 * d;

  var lat =
    lat1 -
    ((n1 * t1) / r1) *
      (d2 / 2 -
        ((5 + 3 * t12 + 10 * c1 - 4 * c1 * c1 - 9 * ep2) * d4) / 24 +
        ((61 + 90 * t12 + 298 * c1 + 45 * t12 * t12 - 252 * ep2 - 3 * c1 * c1) *
          d6) /
          720);
  var lon =
    LON0 +
    (d -
      ((1 + 2 * t12 + c1) * d3) / 6 +
      ((5 - 2 * c1 + 28 * t12 - 3 * c1 * c1 + 8 * ep2 + 24 * t12 * t12) * d5) /
        120) /
      Math.cos(lat1);

  return { lon: lon, lat: lat };
}

var DEG = Math.PI / 180;

function wgs84ToGk4(lon, lat) {
  var onBessel = ecefToGeodetic(
    BESSEL,
    helmert(geodeticToEcef(WGS84, lon * DEG, lat * DEG), -1),
  );
  return tmForward(BESSEL, onBessel.lon, onBessel.lat);
}

function gk4ToWgs84(easting, northing) {
  var onBessel = tmInverse(BESSEL, easting, northing);
  var g = ecefToGeodetic(
    WGS84,
    helmert(geodeticToEcef(BESSEL, onBessel.lon, onBessel.lat), 1),
  );
  return { lon: g.lon / DEG, lat: g.lat / DEG };
}

export const wgs84ToGk4 = wgs84ToGk4;
export const gk4ToWgs84 = gk4ToWgs84;

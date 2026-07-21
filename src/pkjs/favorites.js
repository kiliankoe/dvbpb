// Favourite stops, kept phone-side: pkjs holds the GK4 coordinates needed to
// compute distances, and the merged list crosses the wire like any other
// stops response.

// GK4 easting/northing are metres, so plain euclidean distance is exact enough
function distance(stop, gk) {
  if (!gk || stop.easting == null) return null;
  var dx = gk.easting - stop.easting;
  var dy = gk.northing - stop.northing;
  return Math.round(Math.sqrt(dx * dx + dy * dy));
}

// Favourites first (nearest first when a location is known), then the nearby
// stops that aren't already favourites.
function merge(favs, nearby, gk) {
  var favIds = {};
  var out = favs.map(function (f) {
    favIds[f.id] = true;
    return {
      id: f.id,
      name: f.name,
      distance: distance(f, gk),
      fav: true,
      easting: f.easting,
      northing: f.northing,
    };
  });
  out.sort(function (a, b) {
    return (
      (a.distance == null ? Infinity : a.distance) -
      (b.distance == null ? Infinity : b.distance)
    );
  });
  return out.concat(
    (nearby || []).filter(function (s) {
      return !favIds[s.id];
    }),
  );
}

function toggle(favs, stop) {
  var without = favs.filter(function (f) {
    return f.id !== stop.id;
  });
  if (without.length < favs.length) return without;
  return favs.concat([
    {
      id: stop.id,
      name: stop.name,
      easting: stop.easting,
      northing: stop.northing,
    },
  ]);
}

export const merge = merge;
export const toggle = toggle;
export const distance = distance;

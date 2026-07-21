const test = require("node:test");
const assert = require("node:assert/strict");

const favorites = require("../src/pkjs/favorites");

const albertplatz = {
  id: "33000013",
  name: "Albertplatz",
  easting: 4622549,
  northing: 5660141,
};
const postplatz = {
  id: "33000037",
  name: "Postplatz",
  easting: 4621656,
  northing: 5658731,
};

test("merge puts favourites first with computed distances and no duplicates", () => {
  const nearby = [
    { id: "33000013", name: "Albertplatz", distance: 50 },
    { id: "33000999", name: "Carolaplatz", distance: 480 },
  ];
  const gk = {
    easting: albertplatz.easting + 50,
    northing: albertplatz.northing,
  };
  const out = favorites.merge([albertplatz], nearby, gk);

  assert.equal(out.length, 2);
  assert.equal(out[0].id, "33000013");
  assert.equal(out[0].fav, true);
  assert.equal(out[0].distance, 50);
  assert.equal(out[1].id, "33000999");
  assert.ok(!out[1].fav);
});

test("merge sorts favourites by distance", () => {
  const gk = { easting: postplatz.easting + 100, northing: postplatz.northing };
  const out = favorites.merge([albertplatz, postplatz], [], gk);
  assert.deepEqual(
    out.map((s) => s.id),
    [postplatz.id, albertplatz.id],
  );
});

test("merge without a location leaves favourite distances unknown", () => {
  const out = favorites.merge([albertplatz], [{ id: "x", name: "X" }], null);
  assert.equal(out[0].distance, null);
  assert.equal(out[1].id, "x");
});

test("toggle adds an unknown stop and removes a known one", () => {
  const one = favorites.toggle([], albertplatz);
  assert.equal(one.length, 1);
  assert.equal(one[0].id, albertplatz.id);
  const none = favorites.toggle(one, { id: albertplatz.id });
  assert.equal(none.length, 0);
});

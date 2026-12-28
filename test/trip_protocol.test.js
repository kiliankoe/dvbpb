const test = require("node:test");
const assert = require("node:assert/strict");

const protocol = require("../src/pkjs/protocol");
const trip = require("../src/pkjs/vvo/trip");
const fixture = require("./fixtures/trip.json");

// fixture: 21 previous stops, current at index 21, one more after

test("tripMessage sends the whole run, start to terminus", () => {
  const stops = trip.parse(fixture);
  const msg = protocol.tripMessage(stops, 40);

  assert.equal(msg.MSG_TYPE, protocol.MSG.TRIP);
  const rows = msg.ROWS.split(protocol.RS).map((r) => r.split(protocol.US));
  assert.equal(msg.TOTAL, 23);
  assert.equal(rows[0][0], "Wilsdruff Markt"); // out-of-town stops keep their place
  assert.equal(rows[0][2], String(protocol.POS.PREVIOUS));
  assert.equal(rows[21][0], "Hauptbahnhof"); // the Dresden prefix is stripped
  assert.equal(rows[21][2], String(protocol.POS.CURRENT));
  // current stop realtime 1784540820000 -> epoch seconds
  assert.equal(rows[21][1], "1784540820");
  assert.equal(rows[22][2], String(protocol.POS.UPCOMING));
});

test("tripMessage strips the home-city prefix from stop names", () => {
  const stops = [
    {
      name: "Dresden Ammonstraße / Budapester Straße",
      when: 60000,
      position: "Current",
      cancelled: false,
    },
    {
      name: "DD Anton-/Leipziger Straße",
      when: 120000,
      position: "Next",
      cancelled: false,
    },
    {
      name: "Kesselsdorf Straße des Friedens",
      when: 180000,
      position: "Next",
      cancelled: false,
    },
  ];
  const msg = protocol.tripMessage(stops, 40);
  const rows = msg.ROWS.split(protocol.RS).map((r) => r.split(protocol.US));
  assert.equal(rows[0][0], "Ammonstraße / Budapester Straße");
  assert.equal(rows[1][0], "Anton-/Leipziger Straße");
  assert.equal(rows[2][0], "Kesselsdorf Straße des Friedens");
});

test("tripMessage only trims names too long for any row", () => {
  const stops = [
    {
      name: "X".repeat(40),
      when: 60000,
      position: "Current",
      cancelled: false,
    },
    { name: "X".repeat(45), when: 120000, position: "Next", cancelled: false },
  ];
  const msg = protocol.tripMessage(stops, 40);
  const rows = msg.ROWS.split(protocol.RS).map((r) => r.split(protocol.US));
  assert.equal(rows[0][0], "X".repeat(40));
  assert.equal(rows[1][0], "X".repeat(39) + "…");
});

test("a packed 40-stop trip of worst-case names fits the 3 KB watch inbox", () => {
  const stops = [];
  for (let i = 0; i < 40; i++) {
    stops.push({
      name: "X".repeat(45),
      when: i * 60000,
      position: "Previous",
      cancelled: true,
    });
  }
  const ref = [
    "Ersatzv…",
    "ü".repeat(protocol.MAX_DIRECTION_LENGTH),
    "1784540820",
  ].join(protocol.US);
  const msg = protocol.tripMessage(stops, 40, ref);
  const bytes = Buffer.byteLength(msg.ROWS + msg.TRIP_REF);
  assert.ok(bytes < 2600, `ROWS and TRIP_REF are ${bytes} bytes`);
});

test("tripMessage trims the oldest history first when the run exceeds the limit", () => {
  const stops = trip.parse(fixture);
  const msg = protocol.tripMessage(stops, 5);
  const rows = msg.ROWS.split(protocol.RS).map((r) => r.split(protocol.US));
  assert.equal(msg.TOTAL, 5);
  // last five stops: 18..22, with the requested stop at window index 3
  assert.ok(rows[0][0].startsWith("Bernhardstr"));
  assert.equal(rows[3][2], String(protocol.POS.CURRENT));
});

// The response may be another run of the same course entirely (the API
// matches runs by mutable realtime departures); the boarding stop's
// immutable SCHEDULED time is the run's only reliable fingerprint.
test("markBoarding marks positions by the boarding stop's scheduled time", () => {
  const stops = [
    { id: "A", scheduled: 60000, when: 65000, position: "Previous" },
    { id: "B", scheduled: 120000, when: 125000, position: "Previous" },
    { id: "C", scheduled: 180000, when: 185000, position: "Current" },
  ];
  assert.equal(protocol.markBoarding(stops, "B", 120000), 1);
  assert.deepEqual(
    stops.map((s) => s.position),
    ["Previous", "Current", "Upcoming"],
  );
});

test("markBoarding disambiguates loop stops by scheduled time", () => {
  const stops = [
    { id: "L", scheduled: 60000, when: 60000, position: "Previous" },
    { id: "X", scheduled: 120000, when: 120000, position: "Previous" },
    { id: "L", scheduled: 300000, when: 300000, position: "Previous" },
  ];
  assert.equal(protocol.markBoarding(stops, "L", 300000), 2);
  assert.deepEqual(
    stops.map((s) => s.position),
    ["Previous", "Previous", "Current"],
  );
});

test("markBoarding rejects a response from a different run", () => {
  // same stop, but scheduled 5 minutes off — the line's next run
  const stops = [
    { id: "B", scheduled: 420000, when: 420000, position: "Current" },
  ];
  assert.equal(protocol.markBoarding(stops, "B", 120000), -1);
  assert.equal(stops[0].position, "Current"); // untouched
});

test("tripMessage never trims away the requested stop", () => {
  const stop = (i, position) => ({
    name: "Stop " + i,
    when: i * 60000,
    position: position,
    cancelled: false,
  });
  const stops = [];
  for (let i = 0; i < 30; i++)
    stops.push(stop(i, i === 1 ? "Current" : "Next"));
  const msg = protocol.tripMessage(stops, 20);
  const rows = msg.ROWS.split(protocol.RS).map((r) => r.split(protocol.US));
  assert.equal(msg.TOTAL, 20);
  assert.ok(rows.some((r) => r[2] === String(protocol.POS.CURRENT)));
});

// The watch compares the reference byte for byte to drop late responses.
test("trip responses and trip errors echo the reference, other errors omit it", () => {
  const ref = ["365", "Rechenberg-Bienenmühle…", "1784540820"].join(
    protocol.US,
  );
  const err = new Error("network error");

  assert.equal(
    protocol.tripMessage(trip.parse(fixture), 40, ref).TRIP_REF,
    ref,
  );
  assert.equal(protocol.errorMessage(err, ref).TRIP_REF, ref);
  // a key set to undefined would still count as present
  assert.ok(!("TRIP_REF" in protocol.errorMessage(err)));
});

test("tripMessage carries the set reminder and the last used lead", () => {
  const stops = trip.parse(fixture);
  const set = protocol.tripMessage(stops, 40, "ref", 5, 10);
  assert.equal(set.REMINDER, 5);
  assert.equal(set.LAST_LEAD, 10);

  // 0 has to be sent, it tells the watch that no reminder is set
  assert.equal(protocol.tripMessage(stops, 40, "ref", 0, 10).REMINDER, 0);
});

test("reminderMessage carries ERROR only when the request failed", () => {
  const ok = {
    MSG_TYPE: protocol.MSG.REMINDER,
    TRIP_REF: "ref",
    REMINDER: 5,
  };
  assert.notEqual(protocol.MSG.REMINDER, undefined);
  assert.deepEqual(protocol.reminderMessage("ref", 5), ok);
  assert.deepEqual(protocol.reminderMessage("ref", 5, { code: 3 }), {
    ...ok,
    ERROR: 3,
  });
});

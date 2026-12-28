const test = require("node:test");
const assert = require("node:assert/strict");

const protocol = require("../src/pkjs/protocol");
const dm = require("../src/pkjs/vvo/dm");
const fixture = require("./fixtures/dm.json");

test("boardMessage packs grouped rows into one message", () => {
  const board = dm.parse(fixture);
  const msg = protocol.boardMessage(board, "33000028", 5);

  assert.equal(msg.MSG_TYPE, protocol.MSG.BOARD);
  assert.equal(msg.STOP_ID, "33000028");
  assert.equal(msg.STOP_NAME, "Hauptbahnhof");
  assert.equal(msg.TOTAL, 5);

  const rows = msg.ROWS.split(protocol.RS);
  assert.equal(rows.length, 5);
  const first = rows[0].split(protocol.US);
  assert.equal(first[0], "333");
  assert.equal(first[1], "Ammonstraße");
  assert.equal(first[2], "9"); // PlusBus
  // when:flags:delay — absolute departure time in epoch seconds (the watch does
  // the countdown, so it stays correct between refreshes and fits an int32);
  // the 1-minute delay sets the DELAYED bit and follows in seconds, so the
  // watch can tell the scheduled time.
  assert.deepEqual(first[3].split(protocol.TS), [
    "1784540820:" + protocol.FLAG.DELAYED + ":60",
  ]);
});

test("a departure keeps its scheduled time when the prediction changes", () => {
  const scheduledOnWire = (when) => {
    const departures = [
      { line: "3", direction: "Coschütz", scheduled: 600000, when: when },
    ];
    const msg = protocol.boardMessage({ stop: "x", departures }, "1", 5);
    const time = msg.ROWS.split(protocol.US)[3].split(":");
    assert.equal(time[0], String(when / 1000));
    return Number(time[0]) - Number(time[2] || 0);
  };
  // late, on time, early
  assert.deepEqual(
    [720000, 600000, 540000].map(scheduledOnWire),
    [600, 600, 600],
  );
});

test("groupDepartures merges same line and direction, capping the times", () => {
  const dep = (line, direction, when) => ({
    line,
    direction,
    when,
    mot: "Tram",
    delayMinutes: 0,
    cancelled: false,
  });
  const groups = protocol.groupDepartures(
    [
      dep("3", "Coschütz", 1000),
      dep("3", "Wilder Mann", 2000),
      dep("3", "Coschütz", 3000),
      dep("3", "Coschütz", 4000),
      dep("3", "Coschütz", 5000),
      dep("3", "Coschütz", 6000), // fifth Coschütz — dropped by the cap
    ],
    4,
  );

  assert.equal(groups.length, 2);
  assert.equal(groups[0].direction, "Coschütz");
  assert.deepEqual(
    groups[0].departures.map((d) => d.when),
    [1000, 3000, 4000, 5000],
  );
  assert.equal(groups[1].direction, "Wilder Mann");
});

test("groupDepartures orders and caps a group's times by realtime, not feed order", () => {
  const groups = protocol.groupDepartures(
    [20, 10, 30].map((when) => ({ line: "3", direction: "Coschütz", when })),
    2,
  );
  assert.deepEqual(
    groups[0].departures.map((d) => d.when),
    [10, 20],
  );
});

test('boardMessage keeps train line names like "ICE 1653" intact', () => {
  const dep = (line) => ({
    id: "1",
    line,
    direction: "Rostock Hauptbahnhof",
    mot: "Train",
    scheduled: 60000,
    realtime: null,
    when: 60000,
    delayMinutes: 0,
    cancelled: false,
    occupancy: null,
  });
  const board = {
    stop: "Hauptbahnhof",
    place: "Dresden",
    departures: [dep("ICE 1653"), dep("Ersatzverkehr 66")],
  };
  const rows = protocol
    .boardMessage(board, "33000028", 5)
    .ROWS.split(protocol.RS)
    .map((r) => r.split(protocol.US));
  assert.equal(rows[0][0], "ICE 1653");
  assert.equal(rows[1][0], "Ersatzv…");
});

test("boardMessage truncates long directions", () => {
  const board = dm.parse(fixture);
  const msg = protocol.boardMessage(board, "33000028", 8);
  const bus365 = msg.ROWS.split(protocol.RS)
    .map((r) => r.split(protocol.US))
    .find((f) => f[0] === "365");
  assert.ok(bus365[1].length <= protocol.MAX_DIRECTION_LENGTH);
  assert.ok(bus365[1].startsWith("Rechenberg"));
});

test("boardMessage encodes occupancy in the flag bits above FLAG", () => {
  const board = dm.parse(fixture);
  // the only fixture departure with known occupancy: bus 66, ManySeats,
  // one minute late — both facts share the flags field
  const msg = protocol.boardMessage(board, "33000028", 8);
  const bus66 = msg.ROWS.split(protocol.RS)
    .map((r) => r.split(protocol.US))
    .find((f) => f[0] === "66" && f[1] === "Nickern");
  const flags = Number(bus66[3].split(protocol.TS)[0].split(":")[1]);
  assert.equal(flags >> protocol.OCC.SHIFT, protocol.OCC_CODES.ManySeats);
  assert.equal(
    flags & ~(protocol.OCC.MASK << protocol.OCC.SHIFT),
    protocol.FLAG.DELAYED,
  );
});

test("boardMessage sets the cancelled flag on the time entry", () => {
  const board = {
    stop: "X",
    place: "Dresden",
    departures: [
      {
        id: "1",
        line: "62",
        direction: "Löbtau",
        mot: "CityBus",
        scheduled: 60000,
        realtime: null,
        when: 60000,
        delayMinutes: 0,
        cancelled: true,
        occupancy: null,
      },
    ],
  };
  const msg = protocol.boardMessage(board, "X1", 5);
  const times = msg.ROWS.split(protocol.US)[3];
  assert.equal(times, "60:" + protocol.FLAG.CANCELLED);
});

test("a reminded departure is kept when sooner ones fill up its group", () => {
  const [group] = protocol.groupDepartures(
    [10, 20, 30].map((when) => ({ line: "3", direction: "Coschütz", when })),
    2,
    (d) => d.when === 30,
  );
  assert.deepEqual(
    group.departures.map((d) => d.when),
    [10, 30],
  );
});

test("boardMessage pins the group of a reminded departure and marks only that time", () => {
  const dep = (line, minute, extra) => ({
    id: `${line}-${minute}`,
    line,
    direction: "Coschütz",
    mot: "Tram",
    scheduled: minute * 60000,
    realtime: null,
    when: minute * 60000,
    delayMinutes: 0,
    cancelled: false,
    occupancy: null,
    ...extra,
  });
  const board = {
    stop: "Hauptbahnhof",
    place: "Dresden",
    departures: [
      dep("1", 1),
      dep("2", 2),
      dep("3", 3),
      dep("4", 4),
      // not the group's next departure, and in a group beyond the limit
      dep("4", 5, { delayMinutes: 1, occupancy: "ManySeats" }),
    ],
  };
  const msg = protocol.boardMessage(
    board,
    "33000028",
    3,
    (d) => d.id === "4-5",
  );
  const rows = msg.ROWS.split(protocol.RS).map((r) => r.split(protocol.US));
  assert.deepEqual(
    rows.map((f) => f[0]),
    ["4", "1", "2"],
  );

  const [next, reminded] = rows[0][3].split(protocol.TS);
  assert.equal(next, "240:0");
  const [when, flags] = reminded.split(":").map(Number);
  assert.equal(when, 300);
  const { MASK, SHIFT } = protocol.OCC;
  assert.equal((flags >> SHIFT) & MASK, protocol.OCC_CODES.ManySeats);
  assert.equal(
    flags & ~(MASK << SHIFT),
    protocol.FLAG.DELAYED | protocol.FLAG.REMINDER,
  );
});

test("stopsMessage packs stops into one message", () => {
  const pointfinder = require("../src/pkjs/vvo/pointfinder");
  const coordFixture = require("./fixtures/pointfinder_coord.json");
  const stops = pointfinder.stops(pointfinder.parse(coordFixture));
  const msg = protocol.stopsMessage(stops, 3);

  assert.equal(msg.MSG_TYPE, protocol.MSG.STOPS);
  assert.equal(msg.TOTAL, 3);
  const rows = msg.ROWS.split(protocol.RS);
  assert.equal(rows.length, 3);
  assert.deepEqual(rows[0].split(protocol.US), [
    "33000742",
    "Helmholtzstraße",
    "25",
    "",
  ]);
});

test("stopsMessage leaves the distance field empty when unknown", () => {
  const msg = protocol.stopsMessage(
    [{ id: "33000013", name: "Albertplatz" }],
    5,
  );
  assert.deepEqual(msg.ROWS.split(protocol.US), [
    "33000013",
    "Albertplatz",
    "",
    "",
  ]);
});

test("stopsMessage marks favourites", () => {
  const msg = protocol.stopsMessage(
    [{ id: "1", name: "Albertplatz", distance: 50, fav: true }],
    5,
  );
  assert.deepEqual(msg.ROWS.split(protocol.US), [
    "1",
    "Albertplatz",
    "50",
    "1",
  ]);
});

test("boardMessage strips the Dresden prefix from directions", () => {
  const dep = (direction) => ({
    id: "1",
    line: "S2",
    direction,
    mot: "SuburbanRailway",
    scheduled: 60000,
    realtime: null,
    when: 60000,
    delayMinutes: 0,
    cancelled: false,
    occupancy: null,
  });
  const board = {
    stop: "Flughafen",
    place: "Dresden",
    departures: [
      dep("Dresden Hauptbahnhof"),
      dep("DD Hbf"),
      dep("Pirna Bahnhof"),
    ],
  };
  const rows = protocol
    .boardMessage(board, "33000028", 5)
    .ROWS.split(protocol.RS)
    .map((r) => r.split(protocol.US));
  const directions = rows.map((f) => f[1]).sort();
  assert.deepEqual(directions, ["Hauptbahnhof", "Hbf", "Pirna Bahnhof"]);
});

test("findDeparture matches a ref built from a stripped direction", () => {
  const deps = [
    {
      line: "S2",
      direction: "Dresden Hauptbahnhof",
      when: 1990000,
      mot: "SuburbanRailway",
    },
  ];
  const ref = ["S2", "Hauptbahnhof", "1990"].join(protocol.US);
  assert.equal(protocol.findDeparture(deps, ref), deps[0]);
});

test("findDeparture matches a wire-truncated ref, picking the nearest time", () => {
  const dep = (when, direction) => ({
    line: "3",
    direction: direction || "Wilder Mann",
    when,
    mot: "Tram",
  });
  const deps = [dep(1000000), dep(2000000), dep(1000000, "Coschütz")];
  const ref = ["3", "Wilder Mann", "1990"].join(protocol.US);
  assert.equal(protocol.findDeparture(deps, ref), deps[1]);
  assert.equal(
    protocol.findDeparture(deps, ["9", "Kaditz", "1"].join(protocol.US)),
    null,
  );
});

test("findDeparture compares the truncated direction the watch saw", () => {
  const long = "Rechenberg-Bienenmühle Marktplatz über alles";
  const deps = [
    { line: "365", direction: long, when: 5000000, mot: "IntercityBus" },
  ];
  const truncated = long.slice(0, protocol.MAX_DIRECTION_LENGTH - 1) + "…";
  const ref = ["365", truncated, "5000"].join(protocol.US);
  assert.equal(protocol.findDeparture(deps, ref), deps[0]);
});

test("a packed 10-group board stays well under the 2 KB watch inbox", () => {
  const board = dm.parse(fixture);
  // worst case: every group carries 4 times
  board.departures = board.departures.concat(
    board.departures,
    board.departures,
    board.departures,
  );
  const msg = protocol.boardMessage(board, "33000028", 15);
  assert.ok(msg.ROWS.length < 1200, `ROWS is ${msg.ROWS.length} bytes`);
});

test("errorMessage carries the wire code, defaulting uncoded errors to SERVER", () => {
  const err = new Error("network error");
  err.code = protocol.ERR.NETWORK;
  const msg = protocol.errorMessage(err);
  assert.equal(msg.MSG_TYPE, protocol.MSG.ERROR);
  assert.equal(msg.ERROR, protocol.ERR.NETWORK);
  // parse failures and API-level ServiceErrors arrive uncoded
  assert.equal(
    protocol.errorMessage(new Error("VVO ServiceError")).ERROR,
    protocol.ERR.SERVER,
  );
});

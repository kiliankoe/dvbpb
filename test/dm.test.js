const test = require("node:test");
const assert = require("node:assert/strict");

const dm = require("../src/pkjs/vvo/dm");
const fixture = require("./fixtures/dm.json");

test("request builds POST for /dm", () => {
  const r = dm.request("33000028", { limit: 8 });
  assert.equal(r.url, "https://webapi.vvo-online.de/dm");
  assert.deepEqual(JSON.parse(r.body), {
    stopid: "33000028",
    limit: 8,
    shorttermchanges: true,
    format: "json",
  });
});

test("parse normalizes the board", () => {
  const board = dm.parse(fixture);
  assert.equal(board.stop, "Hauptbahnhof");
  assert.equal(board.place, "Dresden");
  assert.equal(board.departures.length, 8);

  const first = board.departures[0];
  assert.equal(first.line, "333");
  assert.equal(first.direction, "Ammonstraße");
  assert.equal(first.mot, "PlusBus");
  assert.equal(first.platform, "5");
  assert.equal(first.scheduled, 1784540760000);
  assert.equal(first.realtime, 1784540820000);
  assert.equal(first.delayMinutes, 1);
  assert.equal(first.when, 1784540820000);
  assert.equal(first.cancelled, false);
  assert.equal(first.occupancy, null);
  assert.equal(first.id, "voe:23333: :R:j26");
});

test("parse keeps early vehicles as negative delay", () => {
  const tram = dm.parse(fixture).departures[2];
  assert.equal(tram.line, "3");
  assert.equal(tram.delayMinutes, -1);
});

test("parse surfaces occupancy only when known", () => {
  const board = dm.parse(fixture);
  assert.equal(board.departures[3].occupancy, "ManySeats");
  assert.equal(board.departures[4].occupancy, null);
});

test("parse falls back to scheduled when realtime is missing", () => {
  const board = dm.parse({
    Name: "X",
    Place: "Dresden",
    Status: { Code: "Ok" },
    Departures: [
      {
        Id: "1",
        LineName: "11",
        Direction: "Zschertnitz",
        Mot: "Tram",
        ScheduledTime: "/Date(1000060000-0000)/",
      },
    ],
  });
  const d = board.departures[0];
  assert.equal(d.realtime, null);
  assert.equal(d.when, 1000060000);
  assert.equal(d.delayMinutes, 0);
});

test("parse flags cancellations", () => {
  const board = dm.parse({
    Name: "X",
    Place: "Dresden",
    Status: { Code: "Ok" },
    Departures: [
      {
        Id: "1",
        LineName: "62",
        Direction: "Löbtau",
        Mot: "CityBus",
        ScheduledTime: "/Date(1000060000-0000)/",
        State: "Cancelled",
        CancelReasons: [{ Reason: "Bauarbeiten" }],
      },
    ],
  });
  assert.equal(board.departures[0].cancelled, true);
});

test("parse throws on error status", () => {
  assert.throws(
    () =>
      dm.parse({
        Status: { Code: "ServiceError", Message: "no it connection" },
      }),
    /ServiceError/,
  );
});

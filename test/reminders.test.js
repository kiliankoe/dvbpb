const test = require("node:test");
const assert = require("node:assert/strict");

const reminders = require("../src/pkjs/reminders");

const MIN = 60000;
const NOW = Date.UTC(2026, 0, 15, 12, 0);

// Frozen, because the functions must leave their inputs alone.
const reminder = (fields) =>
  Object.freeze({
    id: "pin",
    stopid: "33000013",
    tripid: "trip",
    scheduled: NOW + 20 * MIN,
    when: NOW + 20 * MIN,
    lead: 5,
    line: "3",
    direction: "Wilder Mann",
    stop: "Albertplatz",
    ...fields,
  });
const key = ({ stopid, tripid, scheduled }) => ({ stopid, tripid, scheduled });
const ids = (list) => list.map((r) => r.id);

test("a departure is identified by stop, trip and scheduled time together", () => {
  const target = reminder({ id: "target", when: NOW + 23 * MIN });
  const others = [
    reminder({ id: "other stop", stopid: "33000037" }),
    reminder({ id: "other trip", tripid: "trip 2" }),
    reminder({ id: "other time", scheduled: NOW + 80 * MIN }),
  ];
  const list = Object.freeze([...others, target]);

  assert.equal(reminders.find(list, key(target)).id, "target");
  assert.deepEqual(ids(reminders.remove(list, key(target))), ids(others));
  assert.equal(reminders.find(others, key(target)), null);
});

test("save replaces the departure's reminder even after its realtime changed", () => {
  const list = Object.freeze([reminder({ lead: 5 })]);
  const changed = reminder({ lead: 10, when: NOW + 23 * MIN });

  assert.deepEqual(reminders.save(list, changed, NOW), [changed]);
});

test("save drops reminders only once their departure is over an hour past", () => {
  const departed = (id, minutes) =>
    reminder({
      id,
      tripid: id,
      scheduled: NOW - minutes * MIN,
      when: NOW - minutes * MIN,
    });
  const list = Object.freeze([departed("old", 61), departed("recent", 59)]);

  const out = reminders.save(list, reminder({ id: "new" }), NOW);
  assert.deepEqual(ids(out).sort(), ["new", "recent"]);
});

// Whoever moves a pin asks this first: sending it again would remind twice.
test("a reminder has fired from its lead time on, or just before it", () => {
  const r = reminder({ when: NOW + 10 * MIN, lead: 5 });
  assert.equal(reminders.hasFired(r, NOW + 4.5 * MIN), false);
  assert.equal(reminders.hasFired(r, NOW + 5 * MIN - 1000), true);
});

test("a departure moved to within the lead time still reminds, at once", () => {
  const r = reminder({ when: NOW + 6 * MIN, lead: 5 });
  const moved = reminders.reschedule(r, NOW + 3 * MIN);
  const pin = reminders.pin(moved, NOW);
  assert.equal(pin.time, new Date(NOW + 3 * MIN).toISOString());
  assert.equal(pin.reminders[0].time, new Date(NOW).toISOString());
});

test("pin reminds once, lead minutes before the realtime departure", () => {
  const pin = reminders.pin(reminder({ when: NOW + 23 * MIN, lead: 5 }), NOW);

  assert.equal(pin.id, "pin");
  assert.equal(pin.time, new Date(NOW + 23 * MIN).toISOString());
  assert.deepEqual(
    pin.reminders.map((r) => r.time),
    [new Date(NOW + 18 * MIN).toISOString()],
  );
});

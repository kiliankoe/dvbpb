const test = require('node:test');
const assert = require('node:assert/strict');

const protocol = require('../src/pkjs/protocol');
const trip = require('../src/pkjs/vvo/trip');
const fixture = require('./fixtures/trip.json');

test('tripMessage keeps only the current stop onward', () => {
  const stops = trip.parse(fixture);
  const msg = protocol.tripMessage(stops, 20);

  assert.equal(msg.MSG_TYPE, protocol.MSG.TRIP);
  const rows = msg.ROWS.split(protocol.RS).map((r) => r.split(protocol.US));
  // fixture: 21 previous stops, 1 current, 1 next
  assert.equal(msg.TOTAL, 2);
  assert.equal(rows.length, 2);
  assert.equal(rows[0][0], 'Dresden Hauptbahnhof'); // exactly 20 chars, no truncation
  assert.equal(rows[0][2], String(protocol.POS.CURRENT));
  assert.equal(rows[1][2], String(protocol.POS.UPCOMING));
  // current stop realtime 1784540820000 -> epoch seconds
  assert.equal(rows[0][1], '1784540820');
});

test('tripMessage caps the row count', () => {
  const stops = trip.parse(fixture);
  const msg = protocol.tripMessage(stops.map((s) => ({ ...s, position: 'Next' })), 5);
  assert.equal(msg.TOTAL, 5);
});

const test = require('node:test');
const assert = require('node:assert/strict');

const protocol = require('../src/pkjs/protocol');
const trip = require('../src/pkjs/vvo/trip');
const fixture = require('./fixtures/trip.json');

// fixture: 21 previous stops, current at index 21, one more after

test('tripMessage sends the whole run, start to terminus', () => {
  const stops = trip.parse(fixture);
  const msg = protocol.tripMessage(stops, 40);

  assert.equal(msg.MSG_TYPE, protocol.MSG.TRIP);
  const rows = msg.ROWS.split(protocol.RS).map((r) => r.split(protocol.US));
  assert.equal(msg.TOTAL, 23);
  assert.equal(rows[0][0], 'Wilsdruff Markt');
  assert.equal(rows[0][2], String(protocol.POS.PREVIOUS));
  assert.equal(rows[21][0], 'Dresden Hauptbahnhof'); // exactly 20 chars, no truncation
  assert.equal(rows[21][2], String(protocol.POS.CURRENT));
  // current stop realtime 1784540820000 -> epoch seconds
  assert.equal(rows[21][1], '1784540820');
  assert.equal(rows[22][2], String(protocol.POS.UPCOMING));
});

test('tripMessage trims the oldest history first when the run exceeds the limit', () => {
  const stops = trip.parse(fixture);
  const msg = protocol.tripMessage(stops, 5);
  const rows = msg.ROWS.split(protocol.RS).map((r) => r.split(protocol.US));
  assert.equal(msg.TOTAL, 5);
  // last five stops: 18..22, with the requested stop at window index 3
  assert.ok(rows[0][0].startsWith('Dresden Bernhardstr'));
  assert.equal(rows[3][2], String(protocol.POS.CURRENT));
});

test('tripMessage never trims away the requested stop', () => {
  const stop = (i, position) => ({
    name: 'Stop ' + i, when: i * 60000, position: position, cancelled: false,
  });
  const stops = [];
  for (let i = 0; i < 30; i++) stops.push(stop(i, i === 1 ? 'Current' : 'Next'));
  const msg = protocol.tripMessage(stops, 20);
  const rows = msg.ROWS.split(protocol.RS).map((r) => r.split(protocol.US));
  assert.equal(msg.TOTAL, 20);
  assert.ok(rows.some((r) => r[2] === String(protocol.POS.CURRENT)));
});

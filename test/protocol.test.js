const test = require('node:test');
const assert = require('node:assert/strict');

const protocol = require('../src/pkjs/protocol');
const dm = require('../src/pkjs/vvo/dm');
const fixture = require('./fixtures/dm.json');

test('motCode maps known modes and falls back to 0', () => {
  assert.equal(protocol.motCode('Tram'), 1);
  assert.equal(protocol.motCode('CityBus'), 2);
  assert.equal(protocol.motCode('PlusBus'), 9);
  assert.equal(protocol.motCode('Spaceship'), 0);
  assert.equal(protocol.motCode(undefined), 0);
});

test('boardMessage packs the board into one message', () => {
  const board = dm.parse(fixture);
  const msg = protocol.boardMessage(board, '33000028', 5);

  assert.equal(msg.MSG_TYPE, protocol.MSG.BOARD);
  assert.equal(msg.STOP_ID, '33000028');
  assert.equal(msg.STOP_NAME, 'Hauptbahnhof');
  assert.equal(msg.TOTAL, 5);

  const rows = msg.ROWS.split(protocol.RS);
  assert.equal(rows.length, 5);
  const first = rows[0].split(protocol.US);
  assert.equal(first[0], '333');
  assert.equal(first[1], 'Ammonstraße');
  // absolute departure time in epoch seconds — the watch does the countdown,
  // so it stays correct between refreshes (and fits an int32)
  assert.equal(first[2], '1784540820');
  assert.equal(first[3], '1'); // delay
  assert.equal(first[4], '9'); // PlusBus
  assert.equal(first[5], '0'); // flags
});

test('boardMessage truncates long directions', () => {
  const board = dm.parse(fixture);
  const msg = protocol.boardMessage(board, '33000028', 8);
  const bus365 = msg.ROWS.split(protocol.RS)
    .map((r) => r.split(protocol.US))
    .find((f) => f[0] === '365');
  assert.ok(bus365[1].length <= protocol.MAX_DIRECTION_LENGTH);
  assert.ok(bus365[1].startsWith('Rechenberg'));
});

test('boardMessage sets the cancelled flag', () => {
  const board = {
    stop: 'X',
    place: 'Dresden',
    departures: [{
      id: '1', line: '62', direction: 'Löbtau', mot: 'CityBus',
      scheduled: 1000, realtime: null, when: 1000,
      delayMinutes: 0, cancelled: true, occupancy: null,
    }],
  };
  const msg = protocol.boardMessage(board, 'X1', 5);
  const flags = parseInt(msg.ROWS.split(protocol.US)[5], 10);
  assert.equal(flags & protocol.FLAG.CANCELLED, protocol.FLAG.CANCELLED);
});

test('stopsMessage packs stops into one message', () => {
  const pointfinder = require('../src/pkjs/vvo/pointfinder');
  const coordFixture = require('./fixtures/pointfinder_coord.json');
  const stops = pointfinder.stops(pointfinder.parse(coordFixture));
  const msg = protocol.stopsMessage(stops, 3);

  assert.equal(msg.MSG_TYPE, protocol.MSG.STOPS);
  assert.equal(msg.TOTAL, 3);
  const rows = msg.ROWS.split(protocol.RS);
  assert.equal(rows.length, 3);
  assert.deepEqual(rows[0].split(protocol.US), ['33000742', 'Helmholtzstraße', '25']);
});

test('a packed 10-row board stays well under the 2 KB watch inbox', () => {
  const board = dm.parse(fixture);
  const msg = protocol.boardMessage(board, '33000028', 10);
  assert.ok(msg.ROWS.length < 600, `ROWS is ${msg.ROWS.length} bytes`);
});

test('errorMessage carries a short reason', () => {
  const msg = protocol.errorMessage(new Error('VVO ServiceError: no it connection'));
  assert.equal(msg.MSG_TYPE, protocol.MSG.ERROR);
  assert.ok(msg.ERROR.length <= 32);
});

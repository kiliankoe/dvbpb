const test = require('node:test');
const assert = require('node:assert/strict');

const { parseDate, minutesUntil } = require('../src/pkjs/vvo/dates');

test('parses UTC-suffixed .NET date', () => {
  assert.equal(parseDate('/Date(1784540820000-0000)/'), 1784540820000);
});

test('parses legacy positive-offset .NET date', () => {
  // The offset only annotates local time; the millis are already epoch UTC.
  assert.equal(parseDate('/Date(1512563081000+0100)/'), 1512563081000);
});

test('parses offset-less .NET date', () => {
  assert.equal(parseDate('/Date(1512563081000)/'), 1512563081000);
});

test('returns null for garbage', () => {
  assert.equal(parseDate(undefined), null);
  assert.equal(parseDate(''), null);
  assert.equal(parseDate('2017-02-22T15:40:26Z'), null);
});

test('minutesUntil floors and clamps at zero', () => {
  const now = 1784540820000;
  assert.equal(minutesUntil(now + 90 * 1000, now), 1);
  assert.equal(minutesUntil(now + 60 * 1000, now), 1);
  assert.equal(minutesUntil(now + 59 * 1000, now), 0);
  assert.equal(minutesUntil(now - 30 * 1000, now), 0);
  assert.equal(minutesUntil(now + 11 * 60 * 1000, now), 11);
});

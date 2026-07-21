const test = require("node:test");
const assert = require("node:assert/strict");

const { parseDate } = require("../src/pkjs/vvo/dates");

test("parses UTC-suffixed .NET date", () => {
  assert.equal(parseDate("/Date(1784540820000-0000)/"), 1784540820000);
});

test("parses legacy positive-offset .NET date", () => {
  // The offset only annotates local time; the millis are already epoch UTC.
  assert.equal(parseDate("/Date(1512563081000+0100)/"), 1512563081000);
});

test("parses offset-less .NET date", () => {
  assert.equal(parseDate("/Date(1512563081000)/"), 1512563081000);
});

test("returns null for garbage", () => {
  assert.equal(parseDate(undefined), null);
  assert.equal(parseDate(""), null);
  assert.equal(parseDate("2017-02-22T15:40:26Z"), null);
});

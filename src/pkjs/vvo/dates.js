// The WebAPI serves .NET-style dates. The millis are epoch UTC; the trailing
// offset only described local time and has even become "-0000" server-side,
// so it is ignored entirely.
var DATE_RE = /^\/Date\((\d+)(?:[+-]\d{4})?\)\/$/;

function parseDate(value) {
  if (typeof value !== "string") return null;
  var m = DATE_RE.exec(value);
  return m ? parseInt(m[1], 10) : null;
}

function minutesUntil(millis, now) {
  var diff = millis - now;
  if (diff <= 0) return 0;
  return Math.floor(diff / 60000);
}

module.exports = {
  minutesUntil: minutesUntil,
  parseDate: parseDate,
};

// The WebAPI serves .NET-style dates. The millis are epoch UTC; the trailing
// offset only described local time and has even become "-0000" server-side,
// so it is ignored entirely.
var DATE_RE = /^\/Date\((\d+)(?:[+-]\d{4})?\)\/$/;

function parseDate(value) {
  if (typeof value !== "string") return null;
  var m = DATE_RE.exec(value);
  return m ? parseInt(m[1], 10) : null;
}

module.exports = {
  parseDate: parseDate,
};

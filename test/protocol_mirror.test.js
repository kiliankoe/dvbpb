const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const protocol = require("../src/pkjs/protocol");
const pkg = require("../package.json");

// The two ends of the wire cannot share a module: pkjs is ES5 CommonJS fed
// through the Pebble SDK's ancient bundler, the watch side is ESM linked by
// the XS toolchain. So the protocol constants are mirrored by hand, and a
// mismatch fails silently at runtime. These tests parse the watch-side
// sources as text and hold them against the pkjs originals.

const transportSrc = fs.readFileSync(
  path.join(__dirname, "../src/embeddedjs/transport.js"),
  "utf8",
);
const stringsSrc = fs.readFileSync(
  path.join(__dirname, "../src/embeddedjs/ui/strings.js"),
  "utf8",
);

function extractIntObject(src, name) {
  const m = src.match(new RegExp("const " + name + "\\s*=\\s*\\{([^}]*)\\}"));
  assert.ok(m, "const " + name + " not found");
  const obj = {};
  for (const kv of m[1].matchAll(/(\w+):\s*(\d+)/g)) obj[kv[1]] = Number(kv[2]);
  return obj;
}

function extractSeparator(src, name) {
  const m = src.match(
    new RegExp("const " + name + ' = "\\\\x([0-9a-fA-F]{2})"'),
  );
  assert.ok(m, "const " + name + " not found");
  return String.fromCharCode(parseInt(m[1], 16));
}

test("watch KEYS mirror package.json messageKeys, in order", () => {
  // codes on the wire are 10000+index, so the order matters as much as the
  // names
  const m = transportSrc.match(/const KEYS = \[([^\]]*)\]/);
  assert.ok(m, "const KEYS not found");
  const keys = [...m[1].matchAll(/"([^"]+)"/g)].map((k) => k[1]);
  assert.deepEqual(keys, pkg.pebble.messageKeys);
});

test("watch MSG/CMD/FLAG/POS mirror the pkjs protocol", () => {
  assert.deepEqual(extractIntObject(transportSrc, "MSG"), protocol.MSG);
  assert.deepEqual(extractIntObject(transportSrc, "CMD"), protocol.CMD);
  assert.deepEqual(extractIntObject(transportSrc, "FLAG"), protocol.FLAG);
  assert.deepEqual(extractIntObject(transportSrc, "OCC"), protocol.OCC);
  assert.deepEqual(extractIntObject(transportSrc, "POS"), protocol.POS);
});

test("watch record separators mirror the pkjs protocol", () => {
  assert.equal(extractSeparator(transportSrc, "RS"), protocol.RS);
  assert.equal(extractSeparator(transportSrc, "US"), protocol.US);
  assert.equal(extractSeparator(transportSrc, "TS"), protocol.TS);
});

test("every MOT code has a badge color on the watch", () => {
  const paintSrc = fs.readFileSync(
    path.join(__dirname, "../src/embeddedjs/ui/paint.js"),
    "utf8",
  );
  const m = paintSrc.match(/const MOT_RGB = \[([\s\S]*?)\n\];/);
  assert.ok(m, "MOT_RGB not found");
  const entries = m[1].match(/\[\s*\d+,\s*\d+,\s*\d+\s*\]/g) || [];
  // index 0 is the unknown-mode color, which motCode falls back to
  const maxCode = Math.max(...Object.values(protocol.MOT_CODES));
  assert.equal(entries.length, maxCode + 1);
  assert.equal(protocol.motCode("Spaceship"), 0);
});

test("every ERR code has a text in both watch locales", () => {
  const tables = [...stringsSrc.matchAll(/errors:\s*\{([^}]*)\}/g)];
  assert.equal(tables.length, 2, "expected a de and an en error table");
  const codes = Object.values(protocol.ERR).sort((a, b) => a - b);
  for (const t of tables) {
    const found = [...t[1].matchAll(/(\d+):/g)]
      .map((c) => Number(c[1]))
      .sort((a, b) => a - b);
    assert.deepEqual(found, codes);
  }
});

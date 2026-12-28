const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const protocol = require("../src/pkjs/protocol");
const pkg = require("../package.json");

// The two ends of the wire cannot share a module: pkjs is ES5 CommonJS fed
// through the Pebble SDK's ancient bundler, the watch side is C. So the
// protocol constants are mirrored by hand, and a mismatch fails silently at
// runtime. These tests parse the watch-side sources as text and hold them
// against the pkjs originals.

function read(rel) {
  return fs.readFileSync(path.join(__dirname, "..", rel), "utf8");
}

const dvbSrc = read("src/c/dvb.h");
const paletteSrc = read("src/c/palette.c");
const stringsSrc = read("src/c/strings.c");
const stringsHeader = read("src/c/strings.h");

// Values inside `typedef enum { ... } Name;`, with the shared prefix dropped
// so the keys line up with the pkjs objects.
function extractEnum(src, typeName, prefix) {
  const m = src.match(
    new RegExp("typedef enum \\{([^}]*)\\}\\s*" + typeName + ";"),
  );
  assert.ok(m, "enum " + typeName + " not found");
  const obj = {};
  for (const kv of m[1].matchAll(
    new RegExp(prefix + "(\\w+)\\s*=\\s*(\\d+)", "g"),
  )) {
    obj[kv[1]] = Number(kv[2]);
  }
  return obj;
}

function extractDefines(src, prefix) {
  const obj = {};
  for (const kv of src.matchAll(
    new RegExp("#define " + prefix + "(\\w+) (\\d+)", "g"),
  )) {
    obj[kv[1]] = Number(kv[2]);
  }
  return obj;
}

function extractSeparator(src, name) {
  const m = src.match(
    new RegExp("#define " + name + " '\\\\x([0-9a-fA-F]{2})'"),
  );
  assert.ok(m, "#define " + name + " not found");
  return String.fromCharCode(parseInt(m[1], 16));
}

test("every message key the watch uses is declared in package.json", () => {
  // The SDK generates MESSAGE_KEY_* from package.json, so a typo on the watch
  // side is a build error rather than a silent mismatch — but a key dropped
  // from package.json while the C still names it would only fail at link
  // time on a full rebuild, which is easy to miss.
  const used = new Set();
  for (const file of fs.readdirSync(path.join(__dirname, "../src/c"))) {
    if (!file.endsWith(".c")) continue;
    const src = read("src/c/" + file);
    for (const m of src.matchAll(/MESSAGE_KEY_(\w+)/g)) used.add(m[1]);
  }
  assert.ok(used.size > 0, "no message keys found in the watch sources");
  for (const key of used) {
    assert.ok(
      pkg.pebble.messageKeys.includes(key),
      key + " is not in package.json messageKeys",
    );
  }
});

test("watch MSG/CMD/FLAG/OCC/POS mirror the pkjs protocol", () => {
  assert.deepEqual(extractEnum(dvbSrc, "MsgType", "MSG_"), protocol.MSG);
  assert.deepEqual(extractEnum(dvbSrc, "Cmd", "CMD_"), protocol.CMD);
  assert.deepEqual(extractEnum(dvbSrc, "TripPos", "POS_"), protocol.POS);
  assert.deepEqual(extractDefines(dvbSrc, "FLAG_"), protocol.FLAG);
  assert.deepEqual(extractDefines(dvbSrc, "OCC_"), protocol.OCC);
});

test("watch record separators mirror the pkjs protocol", () => {
  assert.equal(extractSeparator(dvbSrc, "RS"), protocol.RS);
  assert.equal(extractSeparator(dvbSrc, "US"), protocol.US);
  assert.equal(extractSeparator(dvbSrc, "TS"), protocol.TS);
});

test("every MOT code has a badge color on the watch", () => {
  const m = paletteSrc.match(
    /MOT_RGB\[MOT_COUNT\]\[3\] = \{([\s\S]*?)\n {2}\};/,
  );
  assert.ok(m, "MOT_RGB not found");
  const entries = m[1].match(/\{\s*\d+,\s*\d+,\s*\d+\s*\}/g) || [];
  // index 0 is the unknown-mode color, which motCode falls back to
  const maxCode = Math.max(...Object.values(protocol.MOT_CODES));
  assert.equal(entries.length, maxCode + 1);
  assert.equal(protocol.motCode("Spaceship"), 0);
});

test("every ERR code has a text in both watch locales", () => {
  assert.partialDeepStrictEqual(
    protocol.ERR,
    extractDefines(stringsHeader, "ERR_"),
  );
  const codes = Object.values(protocol.ERR);
  for (const name of ["ERRORS_DE", "ERRORS_EN"]) {
    const m = stringsSrc.match(
      new RegExp("\\*const " + name + "\\[\\] = \\{([\\s\\S]*?)\\};"),
    );
    assert.ok(m, name + " not found");
    // the tables are indexed by code-1, so length is the whole contract
    assert.equal((m[1].match(/"/g) || []).length / 2, codes.length);
  }
  // and the codes really are a dense 1..n run, or the indexing would skip one
  assert.deepEqual(
    codes.sort((a, b) => a - b),
    codes.map((_, i) => i + 1),
  );
});

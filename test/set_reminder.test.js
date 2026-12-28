const test = require("node:test");
const assert = require("node:assert/strict");

const protocol = require("../src/pkjs/protocol");

// Runs index.js against a phone app with one departure, 30 minutes out.
function startPhone() {
  const when = Math.ceil(Date.now() / 60000 + 30) * 60000;
  const departure = {
    Id: "voe:11003",
    LineName: "3",
    Direction: "Coschütz",
    Mot: "Tram",
    ScheduledTime: `/Date(${when}-0000)/`,
  };
  const phone = { when, departure, pins: {}, sent: [], granted: "granted" };
  const store = {};
  const listeners = {};

  globalThis.localStorage = {
    getItem: (key) => store[key] ?? null,
    setItem: (key, value) => {
      store[key] = value;
    },
  };
  globalThis.XMLHttpRequest = class {
    open() {}
    setRequestHeader() {}
    send() {
      this.status = 200;
      this.responseText = JSON.stringify({
        Name: "Albertplatz",
        Status: { Code: "Ok" },
        Departures: [departure],
      });
      this.onload();
    }
  };
  globalThis.Pebble = {
    addEventListener: (name, fn) => {
      listeners[name] = fn;
    },
    sendAppMessage: (msg, ok) => {
      phone.sent.push(msg);
      ok();
    },
    insertTimelinePin: (pin) => {
      if (phone.granted === "granted") phone.pins[pin.id] = pin;
    },
    deleteTimelinePin: (id) => {
      delete phone.pins[id];
    },
    permissions: { query: async () => phone.granted },
  };
  delete require.cache[require.resolve("../src/pkjs/index")];
  require("../src/pkjs/index");

  const ref = ["3", "Coschütz", when / 1000].join(protocol.US);
  phone.command = (cmd, args) =>
    listeners.appmessage({ payload: { CMD: cmd, TRIP_REF: ref, ...args } });
  phone.refresh = () =>
    phone.command(protocol.CMD.GET_DEPARTURES, { STOP_ID: "33000013" });
  phone.remind = (lead) =>
    phone.command(protocol.CMD.SET_REMINDER, { REMINDER: lead });
  phone.settle = () => new Promise(setImmediate);
  phone.refresh();
  return phone;
}

test("setting another lead replaces the departure's pin", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const phone = startPhone();
  phone.remind(5);
  await phone.settle();
  t.mock.timers.tick(1000);
  phone.remind(10);
  await phone.settle();
  assert.equal(Object.keys(phone.pins).length, 1);
});

test("a cancelled departure takes its reminder along", async () => {
  const phone = startPhone();
  phone.remind(5);
  await phone.settle();
  phone.departure.State = "Cancelled";
  phone.refresh();
  assert.deepEqual(phone.pins, {});
});

test("a reminder set seconds before it is due is still confirmed", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const phone = startPhone();
  t.mock.timers.setTime(phone.when - 5 * 60000 - 6000);
  phone.remind(5);
  await phone.settle();
  assert.equal(phone.sent.at(-1).REMINDER, 5);
});

test("a departure stays marked after reminding, until it has left", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const phone = startPhone();
  phone.remind(5);
  await phone.settle();
  const isMarked = () => {
    phone.refresh();
    const flags = phone.sent.at(-1).ROWS.split(":")[1];
    return (flags & protocol.FLAG.REMINDER) !== 0;
  };
  t.mock.timers.setTime(phone.when - 60000);
  assert.equal(isMarked(), true);
  t.mock.timers.setTime(phone.when + 1000);
  assert.equal(isMarked(), false);
});

test("a reminder the phone app doesn't allow is answered with an error", async () => {
  const phone = startPhone();
  phone.granted = "denied";
  phone.remind(5);
  await phone.settle();
  assert.equal(phone.sent.at(-1).ERROR, protocol.ERR.NO_TIMELINE);
});

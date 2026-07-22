import Message from "pebble/message";
import Timer from "timer";
import { errorText } from "strings";

// Must mirror package.json pebble.messageKeys order — codes are 10000+index
// on both sides.
const KEYS = [
  "CMD",
  "STOP_ID",
  "TRIP_REF",
  "MSG_TYPE",
  "TOTAL",
  "ERROR",
  "STOP_NAME",
  "ROWS",
];

export const MSG = { BOARD: 1, STOPS: 3, TRIP: 5, ERROR: 9 };
export const CMD = {
  GET_DEPARTURES: 1,
  GET_NEARBY: 2,
  INIT: 3,
  GET_TRIP: 4,
  TOGGLE_FAV: 5,
};
export const FLAG = { CANCELLED: 1, DELAYED: 2 };
// occupancy level in the flag bits above FLAG:
// 0 unknown, 1 many seats, 2 few seats, 3 standing only
export const OCC = { SHIFT: 2, MASK: 3 };
// trip stop positions relative to the requested stop
export const POS = { PREVIOUS: 0, CURRENT: 1, UPCOMING: 2 };

// Responses arrive as ONE message with rows packed into a delimited string —
// the Alloy runtime keeps only a single pending inbound message, so multi-
// message responses would overwrite each other before the JS reads them.
const RS = "\x1e";
const US = "\x1f";
const TS = "\x1d";

// Identity of a packed board row (line + direction), used to keep the
// cursor on its row when a refresh reorders the board.
export function rowKey(raw) {
  const f = raw.split(US);
  return f[0] + US + f[1];
}

// Shared by the designs whose rows are the wire's grouped rows (one row per
// line + direction).
export function groupItemKey(scr, i) {
  return rowKey(scr.board.rows[i]);
}

// selecting a group means following its very next trip; cancelled ones
// have no vehicle to follow
export function groupSelected(scr) {
  const raw = scr.board.rows[scr.cursor];
  if (!raw) return null;
  const row = parseRow(raw);
  const t = row.times.find((t) => !t.cancelled) || row.times[0];
  return t
    ? { line: row.line, direction: row.direction, mot: row.mot, when: t.when }
    : null;
}

export function parseRow(raw) {
  const f = raw.split(US);
  return {
    line: f[0],
    direction: f[1],
    mot: parseInt(f[2], 10),
    times: f[3]
      ? f[3].split(TS).map((t) => {
          const [when, flags] = t.split(":");
          const bits = parseInt(flags, 10);
          return {
            when: parseInt(when, 10),
            delayed: !!(bits & FLAG.DELAYED),
            cancelled: !!(bits & FLAG.CANCELLED),
            occupancy: (bits >> OCC.SHIFT) & OCC.MASK,
          };
        })
      : [],
  };
}

export default class Transport {
  constructor(handlers) {
    this.handlers = handlers;
    this.canWrite = false;
    this.pending = [];
    this.retry = null;

    const self = this;
    this.message = new Message({
      keys: KEYS,
      // Default buffers are 8200 bytes each and would eat a large slice
      // of the XS heap; a packed board stays under 1 KB, a full 40-stop
      // trip under 2.5 KB even with worst-case names.
      input: 3072,
      output: 256,
      // ECMA-419 IO pattern: write() is only legal after onWritable.
      onWritable() {
        self.canWrite = true;
        self.pump();
      },
      onReadable() {
        const map = this.read();
        if (map) self.dispatch(map);
      },
    });
  }

  pump() {
    if (!this.canWrite || !this.pending.length) return;
    this.canWrite = false;
    try {
      this.message.write(this.pending[0]);
      this.pending.shift();
    } catch (e) {
      // The outbox can refuse a write ("output_begin failed"/"not
      // writable") even right after onWritable, a previous message still
      // in flight or the phone link mid-reconnect. Unhandled, that
      // exception is fatal to the app. The runtime still counts us as
      // writable afterwards, so no further onWritable will come: poll on
      // a timer until the send goes through.
      if (!/output_begin|not writable/.test(String(e))) throw e;
      this.canWrite = true;
      if (!this.retry) {
        this.retry = Timer.set(() => {
          this.retry = null;
          this.pump();
        }, 250);
      }
    }
  }

  send(map) {
    this.pending.push(map);
    this.pump();
  }

  requestDepartures(stopId) {
    this.send(
      new Map([
        ["CMD", CMD.GET_DEPARTURES],
        ["STOP_ID", stopId],
      ]),
    );
  }

  requestNearby() {
    this.send(new Map([["CMD", CMD.GET_NEARBY]]));
  }

  requestInit() {
    this.send(new Map([["CMD", CMD.INIT]]));
  }

  // sel: { line, direction, when } from a board row — pkjs resolves it to a
  // trip id, so those tokens never cross the link
  requestTrip(sel) {
    this.send(
      new Map([
        ["CMD", CMD.GET_TRIP],
        ["TRIP_REF", sel.line + US + sel.direction + US + sel.when],
      ]),
    );
  }

  requestToggleFav(stopId) {
    this.send(
      new Map([
        ["CMD", CMD.TOGGLE_FAV],
        ["STOP_ID", stopId],
      ]),
    );
  }

  dispatch(map) {
    const type = map.get("MSG_TYPE");
    if (type === MSG.BOARD) {
      const packed = map.get("ROWS");
      // rows stay packed as strings (chunk memory); parseRow builds the
      // object form transiently for the few rows actually drawn — a
      // fully parsed board of tiny objects nearly exhausts the slot heap
      this.handlers.onBoard?.({
        stopId: map.get("STOP_ID"),
        stop: map.get("STOP_NAME"),
        total: map.get("TOTAL"),
        rows: packed ? String(packed).split(RS) : [],
        received: Date.now(),
      });
    } else if (type === MSG.STOPS) {
      const packed = map.get("ROWS");
      const rows = packed
        ? String(packed)
            .split(RS)
            .map((raw) => {
              const f = raw.split(US);
              // distance is empty for fallback stops sent without a location
              return {
                id: f[0],
                name: f[1],
                distance: f[2] ? parseInt(f[2], 10) : null,
                fav: f[3] === "1",
              };
            })
        : [];
      this.handlers.onStops?.(rows, map.get("TOTAL"));
    } else if (type === MSG.TRIP) {
      const packed = map.get("ROWS");
      const stops = packed
        ? String(packed)
            .split(RS)
            .map((raw) => {
              const f = raw.split(US);
              return {
                name: f[0],
                when: parseInt(f[1], 10),
                pos: parseInt(f[2], 10),
                cancelled: !!(parseInt(f[3], 10) & FLAG.CANCELLED),
              };
            })
        : [];
      this.handlers.onTrip?.(stops);
    } else if (type === MSG.ERROR) {
      // errors arrive as codes; the texts live watch-side, localized
      this.handlers.onError?.(errorText(map.get("ERROR")));
    }
  }
}

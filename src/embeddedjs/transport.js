import Message from "pebble/message";

// Must mirror package.json pebble.messageKeys order — codes are 10000+index
// on both sides.
const KEYS = [
	"CMD", "STOP_ID", "SEQ",
	"MSG_TYPE", "TOTAL", "ERROR", "STOP_NAME", "ROWS",
];

export const MSG = { BOARD: 1, STOPS: 3, TRIP: 5, ERROR: 9 };
export const CMD = { GET_DEPARTURES: 1, GET_NEARBY: 2, INIT: 3, GET_TRIP: 4 };
export const FLAG = { CANCELLED: 1 };
export const POS = { PREVIOUS: 0, CURRENT: 1, UPCOMING: 2 };

// Responses arrive as ONE message with rows packed into a delimited string —
// the Alloy runtime keeps only a single pending inbound message, so multi-
// message responses would overwrite each other before the JS reads them.
const RS = "\x1e";
const US = "\x1f";

export default class Transport {
	constructor(handlers) {
		this.handlers = handlers;
		this.canWrite = false;
		this.pending = [];

		const self = this;
		this.message = new Message({
			keys: KEYS,
			// Default buffers are 8200 bytes each and would eat half the XS
			// heap; a packed board message stays under 1 KB.
			input: 2048,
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
		this.message.write(this.pending.shift());
	}

	send(map) {
		this.pending.push(map);
		this.pump();
	}

	requestDepartures(stopId) {
		this.send(new Map([
			["CMD", CMD.GET_DEPARTURES],
			["STOP_ID", stopId],
		]));
	}

	requestNearby() {
		this.send(new Map([["CMD", CMD.GET_NEARBY]]));
	}

	requestInit() {
		this.send(new Map([["CMD", CMD.INIT]]));
	}

	requestTrip(seq) {
		this.send(new Map([
			["CMD", CMD.GET_TRIP],
			["SEQ", seq],
		]));
	}

	dispatch(map) {
		const type = map.get("MSG_TYPE");
		if (type === MSG.BOARD) {
			const packed = map.get("ROWS");
			const rows = packed ? String(packed).split(RS).map((raw) => {
				const f = raw.split(US);
				return {
					line: f[0],
					direction: f[1],
					when: parseInt(f[2], 10),
					delay: parseInt(f[3], 10),
					mot: parseInt(f[4], 10),
					cancelled: !!(parseInt(f[5], 10) & FLAG.CANCELLED),
				};
			}) : [];
			this.handlers.onBoard?.({
				stopId: map.get("STOP_ID"),
				stop: map.get("STOP_NAME"),
				total: map.get("TOTAL"),
				rows,
				received: Date.now(),
			});
		} else if (type === MSG.STOPS) {
			const packed = map.get("ROWS");
			const rows = packed ? String(packed).split(RS).map((raw) => {
				const f = raw.split(US);
				return { id: f[0], name: f[1], distance: parseInt(f[2], 10) };
			}) : [];
			this.handlers.onStops?.(rows, map.get("TOTAL"));
		} else if (type === MSG.TRIP) {
			const packed = map.get("ROWS");
			const rows = packed ? String(packed).split(RS).map((raw) => {
				const f = raw.split(US);
				return {
					name: f[0],
					when: parseInt(f[1], 10),
					position: parseInt(f[2], 10),
					cancelled: !!(parseInt(f[3], 10) & FLAG.CANCELLED),
				};
			}) : [];
			this.handlers.onTrip?.(rows);
		} else if (type === MSG.ERROR) {
			this.handlers.onError?.(map.get("ERROR"));
		}
	}
}

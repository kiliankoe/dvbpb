import Message from "pebble/message";

// Must mirror package.json pebble.messageKeys order — codes are 10000+index
// on both sides.
const KEYS = [
	"CMD", "STOP_ID", "SEQ",
	"MSG_TYPE", "TOTAL", "ERROR", "STOP_NAME", "ROWS",
];

// TRIP (MSG 5, CMD 4, POS codes) is parked with the trip screen — restore
// its dispatch branch and requestTrip alongside screens/trip.js; see main.js.
export const MSG = { BOARD: 1, STOPS: 3, ERROR: 9 };
export const CMD = { GET_DEPARTURES: 1, GET_NEARBY: 2, INIT: 3 };
export const FLAG = { CANCELLED: 1, DELAYED: 2 };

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

export function parseRow(raw) {
	const f = raw.split(US);
	return {
		line: f[0],
		direction: f[1],
		mot: parseInt(f[2], 10),
		times: f[3] ? f[3].split(TS).map((t) => {
			const [when, flags] = t.split(":");
			const bits = parseInt(flags, 10);
			return {
				when: parseInt(when, 10),
				delayed: !!(bits & FLAG.DELAYED),
				cancelled: !!(bits & FLAG.CANCELLED),
			};
		}) : [],
	};
}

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
			const rows = packed ? String(packed).split(RS).map((raw) => {
				const f = raw.split(US);
				// distance is empty for fallback stops sent without a location
				return { id: f[0], name: f[1], distance: f[2] ? parseInt(f[2], 10) : null };
			}) : [];
			this.handlers.onStops?.(rows, map.get("TOTAL"));
		} else if (type === MSG.ERROR) {
			this.handlers.onError?.(map.get("ERROR"));
		}
	}
}

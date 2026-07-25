# DVB Pebble

A Pebble watchapp for Dresden's public transport. It shows departures for the stop you're standing at, and can show and follow a specific trip.

Targets emery (Pebble Time 2), gabbro (Pebble Round 2) and flint (Pebble 2 Duo). The watch-side code is C on the native SDK. The phone side (PebbleKit JS) talks to the [VVO WebAPI](https://github.com/kiliankoe/vvo/blob/main/documentation/webapi.md).

On launching the phone geolocates, if you're close enough to the last-used stop it opens that right away, otherwise it offers the nearby stops to pick from. Mark a stop as your favorite by long-pressing Select, it will then stay in the list.
The app group departures by line and direction, counting down in realtime and refreshing every 30 s, marking any potential delays and cancellations. Long-press Select to switch between three departure board designs (two on flint, see below).
Select on a departure opens the vehicle's whole trip, showing its current position (updating live) and your boarding stop. Scroll down to see how long until it reaches your destination.

## Screenshots

### Departure board

|         | emery                                                    | gabbro                                                     |
| ------- | -------------------------------------------------------- | ---------------------------------------------------------- |
| Grouped | ![grouped board on emery](screenshots/emery-grouped.png) | ![grouped board on gabbro](screenshots/gabbro-grouped.png) |
| Focus   | ![focus board on emery](screenshots/emery-focus.png)     | ![focus board on gabbro](screenshots/gabbro-focus.png)     |
| Classic | ![classic board on emery](screenshots/emery-classic.png) | ![classic board on gabbro](screenshots/gabbro-classic.png) |

The focus and grouped designs also show occupancy data if available, as a strip of bars, one per departure of the group in the same order as the times. A taller bar means a fuller vehicle, a short stub means the feed didn't say, so the shape tells you whether waiting for a later departure pays off. In the grouped board the strip follows the destination and gives way when the destination needs the room.

### Trip

The vehicle is a few stops short of the boarding stop, which is the band in the line's color.

| emery                                             | gabbro                                              |
| ------------------------------------------------- | --------------------------------------------------- |
| ![trip view on emery](screenshots/emery-trip.png) | ![trip view on gabbro](screenshots/gabbro-trip.png) |

## Architecture

The watch side is a single window with an update proc dispatching to a small
screen stack (`src/c/app.c`), rather than one native `Window` per screen — the
board needs to be seated on top of the stop list without the list ever being
drawn, which the system window stack has no primitive for.

- `src/c/transport.c` — AppMessage plumbing and the wire parser
- `src/c/chrome.c` — layout metrics, round-screen insets, text and time helpers
- `src/c/screens/` — stops, departures, trip
- `src/c/designs/` — the three board designs behind one vtable
- `src/pkjs/` — the phone side: geolocation, the VVO API, and the packed wire format

Protocol constants are mirrored by hand between `src/pkjs/protocol.js` and
`src/c/dvb.h`; `test/protocol_mirror.test.js` parses both and fails on drift.

Nothing is sent to the phone until it answers `READY`. The phone ACKs
AppMessages at the transport layer before PebbleKit JS is running, so a
command sent in that window is dropped without ever reaching a handler.

## Development

The dev shell is a nix flake (`direnv allow` or `nix develop`). It provides the host tooling and installs `pebble-tool` into a project-local `.uv-tools/` on first entry. The Pebble SDK itself is managed by pebble-tool:

```sh
pebble sdk install latest
tools/fetch-qemu-firmware          # current PebbleOS CI images for the emulators
pebble build
pebble install --emulator gabbro   # and: emery, flint
pnpm test                          # node:test over the pkjs VVO layer
```

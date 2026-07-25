# DVB Pebble

A Pebble watchapp for Dresden's public transport. It shows departures for the stop you're standing at, and can show and follow a specific trip.

Targets six platforms: emery (Pebble Time 2), gabbro (Pebble Round 2) and flint (Pebble 2 Duo) on current hardware, plus basalt (Pebble Time), chalk (Pebble Time Round) and diorite (Pebble 2) from the original run. The watch-side code is C on the native SDK. The phone side (PebbleKit JS) talks to the [VVO WebAPI](https://github.com/kiliankoe/vvo/blob/main/documentation/webapi.md).

On launching the phone geolocates, if you're close enough to the last-used stop it opens that right away, otherwise it offers the nearby stops to pick from. Mark a stop as your favorite by long-pressing Select, it will then stay in the list.
The app group departures by line and direction, counting down in realtime and refreshing every 30 s, marking any potential delays and cancellations. Long-press Select to switch between three departure board designs (two on the smaller screens, see below).
Select on a departure opens the vehicle's whole trip, showing its current position (updating live) and your boarding stop. Scroll down to see how long until it reaches your destination.

emery and gabbro have a touchscreen, so on those every one of those actions has a finger equivalent: drag to scroll, tap a row to open it, hold to do what holding Select does, and sweep left to right to go back. The watch only reports touchdown, position and liftoff, with no system gesture recognizer, so the gestures are worked out in `src/c/touch.c` and end up in the same screen methods the buttons drive. Dragging scrolls in whole rows rather than pixel by pixel, because the boards draw whole rows.

The cursor belongs to the buttons. A finger scrolls the list itself and the highlight steps aside, since under a finger it only gets in the way — you tap what you want rather than aiming a cursor at it. Pressing any button then brings the cursor back to the middle of what's on screen, and does nothing else that press: with no highlight showing there is nothing to open, and guessing would open a row the user can't see.

## Screenshots

### Departure board

|         | emery                                                    | gabbro                                                     | chalk                                                    | basalt                                                     | diorite                                                      | flint                                                    |
| ------- | -------------------------------------------------------- | ---------------------------------------------------------- | -------------------------------------------------------- | ---------------------------------------------------------- | ------------------------------------------------------------ | -------------------------------------------------------- |
| Grouped | ![grouped board on emery](screenshots/emery-grouped.png) | ![grouped board on gabbro](screenshots/gabbro-grouped.png) | ![grouped board on chalk](screenshots/chalk-grouped.png) | ![grouped board on basalt](screenshots/basalt-grouped.png) | ![grouped board on diorite](screenshots/diorite-grouped.png) | ![grouped board on flint](screenshots/flint-grouped.png) |
| Focus   | ![focus board on emery](screenshots/emery-focus.png)     | ![focus board on gabbro](screenshots/gabbro-focus.png)     | —                                                        | —                                                          | —                                                            | —                                                        |
| Classic | ![classic board on emery](screenshots/emery-classic.png) | ![classic board on gabbro](screenshots/gabbro-classic.png) | ![classic board on chalk](screenshots/chalk-classic.png) | ![classic board on basalt](screenshots/basalt-classic.png) | ![classic board on diorite](screenshots/diorite-classic.png) | ![classic board on flint](screenshots/flint-classic.png) |

The focus design wants about 136 px between the header and the scroll hint, which only emery and gabbro have. The smaller screens offer grouped and classic, and focus is compiled out of their binaries rather than offered and cramped.

The focus and grouped designs also show occupancy data if available, as a strip of bars, one per departure of the group in the same order as the times. A taller bar means a fuller vehicle, a short stub means the feed didn't say, so the shape tells you whether waiting for a later departure pays off. In the grouped board the strip follows the destination and gives way when the destination needs the room.

diorite and flint have one bit per pixel, so every accent collapses to white and the shapes carry the meaning instead: line badges invert with the row they sit on, and the stretch of the trip timeline the vehicle hasn't reached is dashed rather than dimmed.

### Trip

The vehicle is a few stops short of the boarding stop, which is the band in the line's color.

| emery                                             | gabbro                                              | chalk                                             | basalt                                              | diorite                                               | flint                                             |
| ------------------------------------------------- | --------------------------------------------------- | ------------------------------------------------- | --------------------------------------------------- | ----------------------------------------------------- | ------------------------------------------------- |
| ![trip view on emery](screenshots/emery-trip.png) | ![trip view on gabbro](screenshots/gabbro-trip.png) | ![trip view on chalk](screenshots/chalk-trip.png) | ![trip view on basalt](screenshots/basalt-trip.png) | ![trip view on diorite](screenshots/diorite-trip.png) | ![trip view on flint](screenshots/flint-trip.png) |

## Architecture

The watch side is a single window with an update proc dispatching to a small
screen stack (`src/c/app.c`), rather than one native `Window` per screen — the
board needs to be seated on top of the stop list without the list ever being
drawn, which the system window stack has no primitive for.

- `src/c/transport.c` — AppMessage plumbing and the wire parser
- `src/c/chrome.c` — layout metrics, round-screen insets, text and time helpers
- `src/c/screens/` — stops, departures, trip
- `src/c/designs/` — the board designs behind one vtable
- `src/c/touch.c` — the gesture recogniser, on the platforms with a touchscreen
- `src/pkjs/` — the phone side: geolocation, the VVO API, and the packed wire format

Nothing but the screen geometry is platform-specific; `chrome.c` derives its
metrics from the window bounds, so round and rectangular screens of any size
fall out of the same code. There are two compile-time switches:
`HAVE_FOCUS_DESIGN` in `dvb.h`, an allowlist of the screens tall enough for the
focus board, and the SDK's own `PBL_TOUCH`, which keeps the gesture code and
the per-screen touch handlers out of the four binaries that have no
touchscreen.

Protocol constants are mirrored by hand between `src/pkjs/protocol.js` and
`src/c/dvb.h`; `test/protocol_mirror.test.js` parses both and fails on drift.

Nothing is sent to the phone until it answers `READY`. The phone ACKs
AppMessages at the transport layer before PebbleKit JS is running, so a
command sent in that window is dropped without ever reaching a handler.

aplite (the original Pebble and Pebble Steel) is out of reach: 24 KB of app
RAM cannot hold the trip buffer and the AppMessage inbox, and the link
overflows by about 5.7 KB.

## Development

The dev shell is a nix flake (`direnv allow` or `nix develop`). It provides the host tooling and installs `pebble-tool` into a project-local `.uv-tools/` on first entry. The Pebble SDK itself is managed by pebble-tool:

```sh
pebble sdk install latest
tools/fetch-qemu-firmware          # current PebbleOS CI images for the emulators
pebble build
pebble install --emulator gabbro   # and: emery, flint, basalt, chalk, diorite
pnpm test                          # node:test over the pkjs VVO layer
```

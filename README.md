# DVB Pebble

A Pebble watchapp for Dresden's public transport. It shows departures for the stop you're standing at, and can show and follow a specific trip.

Targets six platforms: emery (Pebble Time 2), gabbro (Pebble Round 2) and flint (Pebble 2 Duo) on current hardware, plus basalt (Pebble Time), chalk (Pebble Time Round) and diorite (Pebble 2) from the original run. The watch-side code is C on the native SDK. The phone side (PebbleKit JS) talks to the [VVO WebAPI](https://github.com/kiliankoe/vvo/blob/main/documentation/webapi.md).

On launching the phone geolocates, if you're close enough to the last-used stop it opens that right away, otherwise it offers the nearby stops to pick from. Mark a stop as your favorite by long-pressing Select, it will then stay in the list.
The app groups departures by line and direction, counting down in realtime and refreshing every 30 s, marking any potential delays and cancellations. Long-press Select to switch between three departure board designs (two on the smaller screens, see below).
Select on a departure opens the vehicle's whole trip, showing its current position (updating live) and your boarding stop. Scroll down to see how long until it reaches your destination. If you can't catch that one, press Select again (or tap) for the next departure of the same line and direction.
Long-press Select on a trip to be reminded 1, 5, 10, 15 or 20 minutes before it leaves your stop. The reminder is a timeline pin, so it arrives with the app closed or the phone out of reach, but it only follows delays and cancellations while the app is open. The Pebble app has to allow _Timeline_ for this app and asks the first time. The line stays at the top of the board until that departure has left. To remove a reminder, clear it in the app: the app doesn't notice when the pin is removed on the timeline and may add it again.

## Screenshots

|         | Grouped                                                      | Focus                                                  | Classic                                                      | Trip                                                  |
| ------- | ------------------------------------------------------------ | ------------------------------------------------------ | ------------------------------------------------------------ | ----------------------------------------------------- |
| emery   | ![grouped board on emery](screenshots/emery_grouped.png)     | ![focus board on emery](screenshots/emery_focus.png)   | ![classic board on emery](screenshots/emery_classic.png)     | ![trip view on emery](screenshots/emery_trip.png)     |
| gabbro  | ![grouped board on gabbro](screenshots/gabbro_grouped.png)   | ![focus board on gabbro](screenshots/gabbro_focus.png) | ![classic board on gabbro](screenshots/gabbro_classic.png)   | ![trip view on gabbro](screenshots/gabbro_trip.png)   |
| chalk   | ![grouped board on chalk](screenshots/chalk_grouped.png)     | —                                                      | ![classic board on chalk](screenshots/chalk_classic.png)     | ![trip view on chalk](screenshots/chalk_trip.png)     |
| basalt  | ![grouped board on basalt](screenshots/basalt_grouped.png)   | —                                                      | ![classic board on basalt](screenshots/basalt_classic.png)   | ![trip view on basalt](screenshots/basalt_trip.png)   |
| diorite | ![grouped board on diorite](screenshots/diorite_grouped.png) | —                                                      | ![classic board on diorite](screenshots/diorite_classic.png) | ![trip view on diorite](screenshots/diorite_trip.png) |
| flint   | ![grouped board on flint](screenshots/flint_grouped.png)     | —                                                      | ![classic board on flint](screenshots/flint_classic.png)     | ![trip view on flint](screenshots/flint_trip.png)     |

In the trip column the vehicle is a few stops short of the boarding stop, which is the band in the line's color.

The focus and grouped designs also show occupancy data if available, as a strip of bars, one per departure of the group in the same order as the times. A taller bar means a fuller vehicle, a short stub means the feed didn't say, so the shape tells you whether waiting for a later departure pays off.

## Development

The dev shell is a nix flake (`direnv allow` or `nix develop`). It provides the host tooling and installs `pebble-tool` into a project-local `.uv-tools/` on first entry. The Pebble SDK itself is managed by pebble-tool:

```sh
pebble sdk install latest
tools/fetch-qemu-firmware          # current PebbleOS CI images for the emulators
pebble build
pebble install --emulator gabbro   # and: emery, flint, basalt, chalk, diorite
pnpm test                          # node:test over the pkjs VVO layer
```

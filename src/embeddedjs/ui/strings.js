// UI chrome in the watch's language (the setting from the phone app);
// anything but German falls back to English. Stop names, directions and
// line numbers come from the VVO feed and stay German either way.
// `device` is a host global — importing "embedded:provider/builtin" (as the
// typings suggest) fails to link in a mod and kills the app at launch.
const de = (device.info?.language ?? "").startsWith("de");

const S = de
  ? {
      now: "jetzt",
      loading: "Lade…",
      searching: "Suche…",
      trip: "Fahrt",
      nearby: "In der Nähe",
      noDepartures: "Keine Abfahrten",
      noStops: "Keine Haltestellen",
      grouped: "Gruppiert",
      focus: "Fokus",
      classic: "Klassisch",
      errors: {
        1: "Serverfehler",
        2: "Keine Verbindung",
        3: "Keine Antwort",
        4: "Fahrt unbekannt",
      },
    }
  : {
      now: "now",
      loading: "Loading…",
      searching: "Searching…",
      trip: "Trip",
      nearby: "Nearby",
      noDepartures: "No departures",
      noStops: "No stops",
      grouped: "Grouped",
      focus: "Focus",
      classic: "Classic",
      errors: {
        1: "Server error",
        2: "No connection",
        3: "No response",
        4: "Trip unknown",
      },
    };

export default S;

// codes mirror ERR in src/pkjs/protocol.js
export function errorText(code) {
  return S.errors[code] || S.errors[1];
}

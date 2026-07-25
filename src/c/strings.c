#include "strings.h"
#include <pebble.h>
#include <string.h>

static const Strings DE = {
    .loading = "Lade…",
    .searching = "Suche…",
    .trip = "Fahrt",
    .nearby = "In der Nähe",
    .no_departures = "Keine Abfahrten",
    .no_stops = "Keine Haltestellen",
    .grouped = "Gruppiert",
    .focus = "Fokus",
    .classic = "Klassisch",
};

static const Strings EN = {
    .loading = "Loading…",
    .searching = "Searching…",
    .trip = "Trip",
    .nearby = "Nearby",
    .no_departures = "No departures",
    .no_stops = "No stops",
    .grouped = "Grouped",
    .focus = "Focus",
    .classic = "Classic",
};

static const char *const ERRORS_DE[] = {"Serverfehler", "Keine Verbindung",
                                        "Keine Antwort", "Fahrt unbekannt"};
static const char *const ERRORS_EN[] = {"Server error", "No connection",
                                        "No response", "Trip unknown"};

const Strings *S = &EN;
static bool s_de;

void strings_init(void) {
  const char *locale = i18n_get_system_locale();
  s_de = locale && strncmp(locale, "de", 2) == 0;
  S = s_de ? &DE : &EN;
}

const char *error_text(int code) {
  const char *const *table = s_de ? ERRORS_DE : ERRORS_EN;
  if (code < 1 || code > 4) code = 1;
  return table[code - 1];
}

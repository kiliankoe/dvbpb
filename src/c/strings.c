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
    .lead_format = "%d' vorher",
    .no_reminder = "Keine Erinnerung",
    .too_late = "Zu spät",
    .cancelled = "Fällt aus",
    .tips =
        {
            [TIP_FAVORITE] = "Select halten\nfür Favorit",
            [TIP_VIEW] = "Select halten für\nandere Ansicht",
            [TIP_NEXT] = "Select für die\nnächste Abfahrt",
            [TIP_REMINDER] = "Select halten\nfür Erinnerung",
        },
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
    .lead_format = "%d' before",
    .no_reminder = "No reminder",
    .too_late = "Too late",
    .cancelled = "Cancelled",
    .tips =
        {
            [TIP_FAVORITE] = "Hold Select to\nadd a favorite",
            [TIP_VIEW] = "Hold Select to\nchange the view",
            [TIP_NEXT] = "Select shows the\nnext departure",
            [TIP_REMINDER] = "Hold Select\nfor a reminder",
        },
};

static const char *const ERRORS_DE[] = {"Serverfehler", "Keine Verbindung",
                                        "Keine Antwort", "Fahrt unbekannt",
                                        "Timeline erlauben"};
static const char *const ERRORS_EN[] = {"Server error", "No connection",
                                        "No response", "Trip unknown",
                                        "Allow Timeline"};

const Strings *S = &EN;
static bool s_de;

void strings_init(void) {
  const char *locale = i18n_get_system_locale();
  s_de = locale && strncmp(locale, "de", 2) == 0;
  S = s_de ? &DE : &EN;
}

const char *error_text(int code) {
  const char *const *table = s_de ? ERRORS_DE : ERRORS_EN;
  if (code < 1 || code > (int)ARRAY_LENGTH(ERRORS_EN)) code = 1;
  return table[code - 1];
}

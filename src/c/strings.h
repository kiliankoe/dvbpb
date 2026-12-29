#pragma once
#include "tips.h"

// UI chrome in the watch's language (the setting from the phone app);
// anything but German falls back to English. Stop names, directions and line
// numbers come from the VVO feed and stay German either way.
typedef struct {
  const char *loading;
  const char *searching;
  const char *trip;
  const char *nearby;
  const char *no_departures;
  const char *no_stops;
  const char *grouped;
  const char *focus;
  const char *classic;
  const char *lead_format;  // takes the minutes
  const char *no_reminder;
  const char *too_late;
  const char *cancelled;
  const char *tips[TIP_COUNT];  // two lines each
} Strings;

extern const Strings *S;

void strings_init(void);

// codes mirror ERR in src/pkjs/protocol.js
#define ERR_NETWORK 2
const char *error_text(int code);

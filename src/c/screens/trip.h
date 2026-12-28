#pragma once
#include "../dvb.h"

Screen *trip_screen(void);

// `on_select` runs when the user moves on to another departure of the followed
// group, `on_remind` when they set a reminder this many minutes ahead, or clear
// it with 0.
void trip_set_callbacks(void (*on_select)(const Selection *sel),
                        void (*on_remind)(int lead));

void trip_reset(const Selection *sel);
void trip_set(const TripStop *stops, int count, int lead, int last_lead);
// The answer to `on_remind`: the requested lead, and why it failed or NULL.
void trip_set_reminder(int lead, const char *error);

// The followed departure, for the refresh timer; NULL before one is picked.
const Selection *trip_ref(void);
// Once the vehicle reached the terminus there's nothing left to refresh — and
// a finished run's query anchor would drift to the line's next run.
bool trip_finished(void);

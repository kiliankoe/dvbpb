#pragma once
#include "../dvb.h"

Screen *trip_screen(void);

void trip_reset(const Selection *sel);
void trip_set(const TripStop *stops, int count);

// The followed departure, for the refresh timer; NULL before one is picked.
const Selection *trip_ref(void);
// Once the vehicle reached the terminus there's nothing left to refresh — and
// a finished run's query anchor would drift to the line's next run.
bool trip_finished(void);

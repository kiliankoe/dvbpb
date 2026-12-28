#pragma once
#include "dvb.h"

typedef struct {
  void (*on_board)(const Board *board);
  void (*on_stops)(const Stop *stops, int count, int total);
  // `lead` is how many minutes ahead a reminder is set, 0 for none,
  // `last_lead` the one last used at this stop
  void (*on_trip)(const TripStop *stops, int count, int lead, int last_lead);
  // the answer to transport_request_reminder: the requested lead, and why it
  // failed or NULL
  void (*on_reminder)(int lead, const char *error);
  void (*on_error)(const char *reason);
} TransportHandlers;

void transport_init(const TransportHandlers *handlers);
void transport_deinit(void);

void transport_request_departures(const char *stop_id);
void transport_request_nearby(void);
void transport_request_init(void);
// pkjs resolves the reference to a trip id, so those tokens never cross the
// link
void transport_request_trip(const Selection *sel);
// Sets the reminder of the latest trip asked for, or clears it with 0.
void transport_request_reminder(int lead);
void transport_request_toggle_fav(const char *stop_id);

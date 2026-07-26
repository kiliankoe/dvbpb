#pragma once
#include "dvb.h"

typedef struct {
  void (*on_board)(const Board *board);
  void (*on_stops)(const Stop *stops, int count, int total);
  void (*on_trip)(const TripStop *stops, int count);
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
void transport_request_toggle_fav(const char *stop_id);

#pragma once
#include "../dvb.h"

Screen *departures_screen(void);

void departures_set_callback(void (*on_select)(const Selection *sel));
void departures_reset(const char *title);
void departures_set_board(const Board *board);

// State the designs draw from.
const Board *departures_board(void);
bool departures_has_board(void);
int departures_cursor(void);
int departures_scroll(void);
// pixels of the top row already scrolled out of view
int departures_scroll_offset(void);
int departures_picking(void);  // -1 when not previewing a design
// true while a finger scroll has the cursor stepped aside; the boards draw no
// highlight then
bool departures_cursor_hidden(void);
// bumped on every board replacement, so a design can cache derived views
uint32_t departures_generation(void);

// stop id of the board on screen, for the refresh timer; NULL when empty
const char *departures_stop_id(void);
// seconds since the board arrived, for topping up a stale board on return
int departures_age(void);

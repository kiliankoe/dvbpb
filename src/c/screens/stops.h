#pragma once
#include "../dvb.h"

Screen *stops_screen(void);

void stops_set_callbacks(void (*on_select)(const Stop *stop),
                         void (*on_toggle_fav)(const Stop *stop));
void stops_set(const Stop *list, int count, int total);
// false until the first list arrives; smart entry can seat this screen under
// the board without ever having fetched it
bool stops_has_data(void);

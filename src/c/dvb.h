#pragma once
#include <pebble.h>

// Wire protocol, mirroring src/pkjs/protocol.js. Responses arrive as ONE
// AppMessage with rows packed into a delimited string.

#define RS '\x1e'
#define US '\x1f'
#define TS '\x1d'

typedef enum {
  MSG_BOARD = 1,
  MSG_STOPS = 3,
  MSG_TRIP = 5,
  MSG_REMINDER = 7,
  MSG_ERROR = 9,
} MsgType;

typedef enum {
  CMD_GET_DEPARTURES = 1,
  CMD_GET_NEARBY = 2,
  CMD_INIT = 3,
  CMD_GET_TRIP = 4,
  CMD_TOGGLE_FAV = 5,
  CMD_SET_REMINDER = 6,
} Cmd;

#define FLAG_CANCELLED 1
#define FLAG_DELAYED 2
#define FLAG_REMINDER 16
// occupancy level rides in the flag bits between DELAYED and REMINDER:
// 0 unknown, 1 many seats, 2 few seats, 3 standing only
#define OCC_SHIFT 2
#define OCC_MASK 3

// trip stop positions relative to the requested stop
typedef enum { POS_PREVIOUS = 0, POS_CURRENT = 1, POS_UPCOMING = 2 } TripPos;

// Row counts match the limits pkjs sends. Byte caps are the UTF-8 worst case
// for protocol.js's character counts — German umlauts cost two bytes each.
#define MAX_BOARD_ROWS 15
#define MAX_TIMES 4
#define MAX_STOPS 10
#define MAX_TRIP_STOPS 40

#define LINE_CAP 20        // 8 chars
#define DIR_CAP 72         // 32 chars
#define STOP_NAME_CAP 52   // 22 chars
#define BOARD_NAME_CAP 56  // 24 chars
#define TRIP_NAME_CAP 88   // 40 chars
#define STOP_ID_CAP 12

typedef struct {
  time_t when;
  time_t scheduled;  // unlike when, the same after every refresh
  uint8_t occupancy;
  bool delayed;
  bool cancelled;
  bool reminder;
} DepTime;

typedef struct {
  char line[LINE_CAP];
  char direction[DIR_CAP];
  uint8_t mot;
  uint8_t time_count;
  DepTime times[MAX_TIMES];
} BoardRow;

typedef struct {
  char stop_id[STOP_ID_CAP];
  char stop[BOARD_NAME_CAP];
  int total;
  uint8_t row_count;
  time_t received;
  BoardRow rows[MAX_BOARD_ROWS];
} Board;

typedef struct {
  char id[STOP_ID_CAP];
  char name[STOP_NAME_CAP];
  int32_t distance;  // -1 for fallback stops sent without a location
  bool fav;
} Stop;

typedef struct {
  char name[TRIP_NAME_CAP];
  time_t when;
  uint8_t pos;
  bool cancelled;
} TripStop;

// A departure picked on the board. It keeps a copy of its whole row, so the
// trip screen can move on to the later departures without the board, which may
// be replaced underneath it.
typedef struct {
  BoardRow row;
  uint8_t slot;  // index into row.times
} Selection;

// The focus board needs ~136 px between the header and the scroll hint, which
// only the two large screens have; the rest ship grouped and classic. Stated
// as an allowlist so a platform added later leaves it out until someone has
// looked at whether it fits.
#if defined(PBL_PLATFORM_EMERY) || defined(PBL_PLATFORM_GABBRO)
#define HAVE_FOCUS_DESIGN 1
#endif

typedef enum {
  BTN_UP,
  BTN_DOWN,
  BTN_SELECT,
  BTN_SELECT_LONG,
} ButtonAction;

// Tiny screen vtable: the top of the stack is visible and gets the buttons.
// Concrete screens embed this as their first member.
typedef struct Screen {
  void (*draw)(struct Screen *s, GContext *ctx);
  void (*on_button)(struct Screen *s, ButtonAction which);
  bool (*on_back)(struct Screen *s);  // true when the screen consumed it
  void (*tick)(struct Screen *s);
  void (*set_error)(struct Screen *s, const char *reason);
  int (*tips)(struct Screen *s);  // TIP_BITs that apply right now
#ifdef PBL_TOUCH
  // Finger travel worth one step of the view, and the step itself, for what
  // moves in steps the way Up and Down do.
  int (*scroll_step)(struct Screen *s);
  void (*drag_by)(struct Screen *s, int dir);
  // While there is no step, the view follows the finger by the pixel instead.
  // Catching stops a list still gliding, and is false when none was.
  bool (*catch_scroll)(struct Screen *s);
  void (*scroll_by)(struct Screen *s, int delta);
  void (*release_scroll)(struct Screen *s, int velocity);
  void (*on_tap)(struct Screen *s, int16_t y);
  void (*on_long_press)(struct Screen *s, int16_t y);
#endif
} Screen;

// Redraw request from anywhere; the app owns the single window's layer.
void app_mark_dirty(void);
// The top of the screen stack, and the Back action in full (a screen may
// swallow it, otherwise the stack pops). Shared by the button and the sweep.
Screen *app_top_screen(void);
void app_back(void);

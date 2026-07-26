#pragma once

// Touch input, on the platforms that have a screen for it (PBL_TOUCH: emery
// and gabbro). Elsewhere this compiles to nothing and the buttons are all
// there is.
#ifdef PBL_TOUCH
void touch_init(void);
void touch_deinit(void);
#else
#define touch_init() ((void)0)
#define touch_deinit() ((void)0)
#endif

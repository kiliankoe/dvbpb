#include <pebble.h>

int main(void) {
  Window *w = window_create();
  window_stack_push(w, true);

  // Request roomier XS heaps than the ~32 KB default machine. Firmware
  // older than 2026-07-03 (e.g. the SDK 4.17 emulator) silently ignores
  // these sizes due to a variable-shadowing bug and keeps the default
  // machine — the JS side is written to fit that. Fixed firmware allocates
  // the requested heaps from the app's ~120 KB heap.
  ModdableCreationRecord cr = {
    .recordSize = sizeof(cr),
    .stack = 6144,
    .slot = 24576,
    .chunk = 24576,
#ifdef PBL_DEBUG
    // Built with `pebble build --debug`: enable the xsbug JavaScript debugger.
    .flags = kModdableCreationFlagDebug,
#endif
  };
  moddable_createMachine(&cr);

  window_destroy(w);
}

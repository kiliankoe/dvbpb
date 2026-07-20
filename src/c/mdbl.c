#include <pebble.h>

// No-op FFI builder: pre-2026-07-03 firmware (the SDK 4.17 emulator) drops
// the explicit heap sizes above (variable-shadowing bug), but a non-NULL
// fxBuildFFI makes it split the static arena evenly instead: ~13 KB slot
// heap (vs 8) at the cost of a small chunk heap (~3 KB vs 8). This app is
// slot-hungry and chunk-light, so that trade wins. Fixed firmware ignores
// this split (staticSize is cleared) and honors the explicit sizes.
static void prv_no_ffi(void *the) {}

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
    .fxBuildFFI = prv_no_ffi,
#ifdef PBL_DEBUG
    // Built with `pebble build --debug`: enable the xsbug JavaScript debugger.
    .flags = kModdableCreationFlagDebug,
#endif
  };
  moddable_createMachine(&cr);

  window_destroy(w);
}

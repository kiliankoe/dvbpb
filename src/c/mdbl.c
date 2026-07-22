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

  // Sized empirically: at 24 KB each the machine dies at boot once all
  // three board designs link; 32 KB each booted but died sporadically on
  // the trip screen once that linked as a fourth module; 48 KB each
  // exceeds the app RAM budget (boot fails). 40 KB each maps fine in the
  // gabbro emulator but on an emery watch leaves too little C heap for
  // launch: fxMapArchive must applib_malloc the whole ~30 KB XS archive
  // plus scratch from the same heap, and fails with the generic
  // "Alloy: Fatal Error: fxMapArchive failed" (peak heap usage at
  // 40+40 was 121880 of 122560 bytes). Slot stays at 40 KB because the
  // app is slot-hungry; chunk takes the cut to free ~12 KB for the
  // archive mapping. Firmware older than 2026-07-03 silently ignores
  // these sizes due to a variable-shadowing bug and keeps the ~32 KB
  // default machine, which this app no longer fits — the stock SDK 4.17
  // emulator needs the firmware swap from tools/fetch-qemu-firmware.
  ModdableCreationRecord cr = {
    .recordSize = sizeof(cr),
    .stack = 6144,
    .slot = 40960,
    .chunk = 28672,
    .fxBuildFFI = prv_no_ffi,
#ifdef PBL_DEBUG
    // Built with `pebble build --debug`: enable the xsbug JavaScript debugger.
    .flags = kModdableCreationFlagDebug,
#endif
  };
  moddable_createMachine(&cr);

  window_destroy(w);
}

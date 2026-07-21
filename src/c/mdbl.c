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
  // three board designs link; 32 KB booted but died sporadically on the
  // trip screen once that linked as a fourth module; 48 KB each exceeds
  // the app RAM budget (boot fails), 40 KB each boots and leaves
  // peak-allocation headroom. Firmware older than 2026-07-03 silently
  // ignores these sizes due to a variable-shadowing bug and keeps the
  // ~32 KB default machine, which this app no longer fits — the stock
  // SDK 4.17 emulator needs the firmware swap from
  // tools/fetch-qemu-firmware.
  ModdableCreationRecord cr = {
    .recordSize = sizeof(cr),
    .stack = 6144,
    .slot = 40960,
    .chunk = 40960,
    .fxBuildFFI = prv_no_ffi,
#ifdef PBL_DEBUG
    // Built with `pebble build --debug`: enable the xsbug JavaScript debugger.
    .flags = kModdableCreationFlagDebug,
#endif
  };
  moddable_createMachine(&cr);

  window_destroy(w);
}

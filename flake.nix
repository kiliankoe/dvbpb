{
  description = "DVB Pebble dev shell";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixpkgs-unstable";

  outputs =
    { self, nixpkgs }:
    let
      forAllSystems = nixpkgs.lib.genAttrs [
        "aarch64-darwin"
        "x86_64-darwin"
        "aarch64-linux"
        "x86_64-linux"
      ];
    in
    {
      devShells = forAllSystems (
        system:
        let
          pkgs = nixpkgs.legacyPackages.${system};
        in
        {
          # mkShellNoCC: nix's cc wrapper exports CC/STRINGS/... which override
          # the SDK's arm-none-eabi toolchain in waf and Moddable makefiles.
          default = pkgs.mkShellNoCC {
            packages = with pkgs; [
              python3
              uv
              nodejs
              pnpm
              biome
              libpng
              pkg-config
            ];

            shellHook = ''
              # nix develop sets a unique TMPDIR per invocation, but
              # pebble-tool tracks running emulators in $TMPDIR. Pin it so
              # every shell finds the same registry and reuses the emulator.
              export TMPDIR=/tmp

              # Keep pebble-tool out of the global uv tool dir; the SDK itself
              # lands in ~/Library/Application Support/Pebble SDK (prebuilt
              # native binaries, so no patchelf needed on macOS; on NixOS it
              # would be).
              export UV_TOOL_DIR="$PWD/.uv-tools"
              export UV_TOOL_BIN_DIR="$PWD/.uv-tools/bin"
              export PATH="$UV_TOOL_BIN_DIR:$PATH"

              # Emulator windows get a watch-body skin; see tools/qemu-decorated.
              export PEBBLE_QEMU_PATH="$PWD/tools/qemu-decorated"
              if [ ! -x "$UV_TOOL_BIN_DIR/pebble" ]; then
                uv tool install pebble-tool
              fi
            '';
          };
        }
      );
    };
}

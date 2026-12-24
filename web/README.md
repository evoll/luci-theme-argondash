# Browser OpenWrt emulator

[Русская версия](README_RU.md)

The independent `web/` directory is excluded from the LuCI theme package. GitHub Pages publishes the browser emulator after the build and smoke tests pass.

## Guest profiles

The build uses the Xiaomi Mi Router AX3000T (`xiaomi_mi-router-ax3000t`) ImageBuilder profile from `mediatek/filogic` for OpenWrt 23.05, 24.10 and 25.12. Release numbers are pinned in `versions.env`. The latest synchronized ArgonDash theme and configurator packages, including Russian translations, are installed.

QEMU's `virt` machine does not emulate the MT7981 SoC. The build extracts the Xiaomi profile's root filesystem and combines it with an `armsr/armv8` kernel and matching kernel modules for the virtual machine. This is a hybrid demo image. It cannot run the Xiaomi kernel, bootloader, Wi-Fi radio or hardware switch. It is not a flashable Xiaomi firmware image.

LuCI is served by the guest's uhttpd. A service worker forwards HTTP requests through a 9P file queue to the guest. The guest signals readiness through 9P and serial output. The console is collapsed by default. Stop removes the runtime without reloading the page. The guest has no emulated Ethernet adapter or internet access. LuCI requests use loopback and 9P, avoiding virtio-net transmit stalls.

## Build and test

The workflow `.github/workflows/build-web-emulator.yml` builds QEMU-Wasm and all three guests, checks the assets, and runs native QEMU and Chromium smoke tests. It requires Docker, Bash, curl, jq, zstd, tar, squashfs-tools, e2fsprogs and sudo on Linux. Generated assets are stored as a temporary CI artifact and excluded from Git.

The Pages workflow publishes only the emulator after a successful build on main. Browser startup depends on CPU and available memory. First boot under WebAssembly can take several minutes.

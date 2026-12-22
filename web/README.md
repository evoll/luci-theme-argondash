# ArgonDash browser emulator

This directory is reserved for the browser based OpenWrt emulator. It is separate from the LuCI theme package: the package Makefile installs the theme resources from `htdocs/`, and does not package this directory.

The emulator build targets the OpenWrt `armsr/armv8` QEMU platform. The version selector will start one of three real guests: OpenWrt 23.05, 24.10, or 25.12. The build downloads the latest ArgonDash theme, configurator, and Russian language packages for each selected release family and builds a matching guest image with the OpenWrt ImageBuilder.

The guest image is only useful as a LuCI demo when the browser can reach the guest's `uhttpd` service. QEMU-Wasm's browser networking and inbound LuCI access therefore need to be built and verified together before this directory replaces the currently published Pages site. No static LuCI mock is used as a fallback.

`versions.env` pins the latest OpenWrt point release used for each selector and the QEMU-Wasm source revision. Generated emulator binaries and disk images belong in build output, not in this source directory.

# ArgonDash browser emulator

This directory is reserved for the browser based OpenWrt emulator. It is separate from the LuCI theme package: the package Makefile installs the theme resources from `htdocs/`, and does not package this directory.

The emulator build targets the OpenWrt `armsr/armv8` QEMU platform. The version selector will start one of three real guests: OpenWrt 23.05, 24.10, or 25.12. The build downloads the latest ArgonDash theme, configurator, and Russian language packages for each selected release family and builds a matching guest image with the OpenWrt ImageBuilder.

The guest image is only useful as a LuCI demo when the browser can reach the guest's `uhttpd` service. The page starts QEMU-Wasm with the selected kernel and root filesystem. A service worker proxies LuCI requests through a request queue on QEMU's 9P share; a small OpenWrt service forwards those requests to the guest's own `uhttpd`. This keeps LuCI and its responses inside the real OpenWrt guest. No static LuCI mock is used as a fallback.

The page has Russian and English controls. The selected language is sent as `Accept-Language` to LuCI, while the guest includes the ArgonDash English strings and the Russian translation packages. The terminal stays available for startup diagnostics.

The QEMU-Wasm build uses WebAssembly threads. The service worker adds the cross-origin isolation headers to navigations so the demo can request `SharedArrayBuffer` on static GitHub Pages; terminal dependencies are bundled with the generated emulator assets. The browser bridge requires a secure context and enough memory for the guest image. Its end-to-end startup and LuCI routes must be verified from the published Pages origin before replacing the current `demo/` deployment.

`versions.env` pins the latest OpenWrt point release used for each selector and the QEMU-Wasm source revision. Generated emulator binaries and disk images belong in build output, not in this source directory.

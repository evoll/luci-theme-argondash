# Experimental MT7981 WebAssembly build

The upstream Filogic model is maintained by [stavultras/router-emulator](https://github.com/stavultras/router-emulator), under GPL-2.0-or-later. The import is pinned to commit `03375c24c3e892a76b3df7e6677df31b9949f82c` and uses its QEMU 10.1.0 patch series.

The browser QEMU fork is based on 8.2.0. The experimental build imports the Filogic source and build definitions into that fork to identify API and toolchain incompatibilities. This is an unverified port. It is not used by the production demo. A successful compilation alone does not establish a working router: booting the Xiaomi AX3000T firmware and testing LAN, LuCI login and Dashboard in the browser remain required.

Run the experimental workflow on `feat/mt7981-wasm`. The build requires Docker, Git and network access. The upstream model retains its original license notices.

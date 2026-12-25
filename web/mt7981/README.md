# MT7981 WebAssembly experiment

The Filogic model is imported from [router-emulator](https://github.com/stavultras/router-emulator), pinned to `03375c24c3e892a76b3df7e6677df31b9949f82c`. Its source and patch series retain their upstream GPL notices.

The upstream model targets QEMU 10.1; the browser fork targets QEMU 8.2. The import adapts APIs for compilation. The pinned Xiaomi preset is provided as `xiaomi-mi-router-ax3000t.ini`. The current compatibility shim substitutes the SD card type for eMMC, which needs separate validation for eMMC boards. The Xiaomi preset uses SPI NAND.

The experimental workflow compiles the model to WebAssembly. A successful build does not verify firmware boot, network, or LuCI in a browser. The production demo still uses the ARM virt machine with Xiaomi userspace. A full MT7981 deployment requires a matching flash layout and bootloader, a boot test for each release, and browser network and login verification.

Run the experimental workflow on `feat/mt7981-wasm`. The build requires Docker, Git and network access.

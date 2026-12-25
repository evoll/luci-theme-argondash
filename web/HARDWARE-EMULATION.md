# AX3000T hardware model investigation

The browser demo currently runs OpenWrt armsr on QEMU's virt machine. It does
not emulate the Xiaomi Mi Router AX3000T hardware. An AX3000T firmware image
cannot simply replace an armsr root filesystem on virt.

The native check in .github/workflows/ax3000t-hardware-check.yml builds the
pinned https://github.com/stavultras/router-emulator project, prepares firmware
for each supported release and checks that LuCI's JavaScript is served by the
guest. It is an experimental compatibility check, not a browser build.
Check availability of the selected release images before updating the matrix.

The upstream MT7981 model includes CPU, NAND, boot chain and switch emulation.
Its documentation describes limitations including unimplemented Wi-Fi radio
behavior. Full physical router fidelity is therefore not established.

Browser integration still requires porting the MT7981 QEMU patches to the
WebAssembly build, adapting NAND storage and networking, and verifying boot,
login and navigation in all three versions. Existing virt migration states
cannot be reused for a different machine. Keep hardware test results separate
from claims about browser support.

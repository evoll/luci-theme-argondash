#!/usr/bin/env bash
# Experimental source import. The upstream model targets QEMU 10.1; the browser
# fork targets 8.2. Compilation is the compatibility check for this import.
set -Eeuo pipefail
wasm=${1:?QEMU-Wasm source directory required}
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
git clone --filter=blob:none --depth 1 https://github.com/stavultras/router-emulator.git "$work/router"
git -C "$work/router" fetch --depth 1 origin 03375c24c3e892a76b3df7e6677df31b9949f82c
git -C "$work/router" checkout --detach FETCH_HEAD
git clone --filter=blob:none --depth 1 --branch v10.1.0 https://github.com/qemu/qemu.git "$work/qemu"
git -C "$work/qemu" -c user.name=ArgonDash -c user.email=build@localhost am "$work"/router/qemu-patches/*.patch
test -f "$work/qemu/hw/arm/filogic/filogic_router.c"
test ! -e "$wasm/hw/arm/filogic"
cp -a "$work/qemu/hw/arm/filogic" "$wasm/hw/arm/filogic"
python3 - "$work/qemu" "$wasm" <<'PYIMPORT'
from pathlib import Path
import re, sys
native, wasm = map(Path, sys.argv[1:])
config = (native / 'hw/arm/Kconfig').read_text()
match = re.search(r'(?ms)^config MTK_FILOGIC\n.*?(?=^config |\Z)', config)
if not match:
    raise SystemExit('Upstream Filogic Kconfig entry missing')
build = wasm / 'hw/arm/filogic/meson.build'
build.write_text(build.read_text().replace('arm_common_ss', 'arm_ss'))
# QEMU 8.2 predates the system/ and serial-mm header reorganisation.
headers = {
    'qobject/qlist.h': 'qapi/qmp/qlist.h',
    'qobject/qdict.h': 'qapi/qmp/qdict.h',
    'system/dma.h': 'sysemu/dma.h',
    'system/address-spaces.h': 'exec/address-spaces.h',
    'system/system.h': 'sysemu/sysemu.h',
    'system/block-backend.h': 'sysemu/block-backend.h',
    'system/reset.h': 'sysemu/reset.h',
    'system/runstate.h': 'sysemu/runstate.h',
    'hw/char/serial-mm.h': 'hw/char/serial.h',
}
for source_file in (wasm / 'hw/arm/filogic').glob('*.[ch]'):
    contents = source_file.read_text()
    for old, new in headers.items():
        contents = contents.replace('"' + old + '"', '"' + new + '"')
    contents = re.sub(r'device_class_set_legacy_reset\((\w+),\s*(\w+)\);', r'\1->reset = \2;', contents)
    contents = re.sub(r'(ObjectClass\s*\*\s*\w+\s*,\s*)const void\s*\*', r'\1void *', contents)
    contents = contents.replace('TYPE_EMMC', 'TYPE_SD_CARD')
    contents = contents.replace('FIELD_EX64_IDREG(&ARM_CPU(cpuobj)->isar, ID_AA64MMFR1, PAN)', 'FIELD_EX64(ARM_CPU(cpuobj)->isar.id_aa64mmfr1, ID_AA64MMFR1, PAN)')
    contents = contents.replace('FIELD_DP64_IDREG(&ARM_CPU(cpuobj)->isar, ID_AA64MMFR1, PAN, 1)', 'FIELD_DP64(ARM_CPU(cpuobj)->isar.id_aa64mmfr1, ID_AA64MMFR1, PAN, 1)')
    contents = contents.replace('sdbus_do_command(&s->sdbus, &req, resp, sizeof(resp))', 'sdbus_do_command(&s->sdbus, &req, resp)')
    source_file.write_text(contents)
target = wasm / 'hw/arm/Kconfig'
target.write_text(target.read_text() + '\n' + match.group().replace('select SERIAL_MM', 'select SERIAL'))
meson = wasm / 'hw/arm/meson.build'
source = meson.read_text()
marker = "hw_arch += {'arm': arm_ss}"
if source.count(marker) != 1:
    raise SystemExit('Unexpected QEMU-Wasm ARM build layout')
meson.write_text(source.replace(marker, "subdir('filogic')\n" + marker, 1))
PYIMPORT
echo 'Imported upstream Filogic model; Emscripten compilation will expose QEMU API differences.'

echo 'Imported Kconfig:'
sed -n '/^config MTK_FILOGIC/,/^config /p' "$wasm/hw/arm/Kconfig"
(
  cd "$wasm"
  python3 scripts/minikconf.py --defconfig /tmp/argon-devices.mak /tmp/argon-devices.d \
    configs/devices/aarch64-softmmu/default.mak Kconfig CONFIG_VIRTFS=y CONFIG_TCG=y CONFIG_AARCH64=y
)

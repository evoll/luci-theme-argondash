#!/usr/bin/env bash
set -Eeuo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
source "${repo_root}/web/versions.env"
work_dir="${RUNNER_TEMP:-${TMPDIR:-/tmp}}/argondash-wasm-build"
out_dir="${repo_root}/web/assets"
qemu_dir="${work_dir}/qemu-wasm"
builder_name="argondash-qemu-wasm-builder"

mkdir -p "$work_dir" "$out_dir" "$out_dir/openwrt"
qemu_ready=false
if [[ "${ARGONDASH_MT7981_ONLY:-0}" != 1 && -f "$out_dir/qemu/.complete" && "$(cat "$out_dir/qemu/.complete")" == "fpcast-bigint-sjlj-v19" && -s "$out_dir/qemu/qemu.js" && -s "$out_dir/qemu/qemu-system-aarch64.wasm" && \
      -s "$out_dir/qemu/qemu-system-aarch64.worker.js" && -s "$out_dir/qemu/efi-virtio.rom" && \
      -s "$out_dir/vendor/xterm/lib/xterm.js" && -s "$out_dir/vendor/xterm/css/xterm.css" && \
      -s "$out_dir/vendor/xterm-pty/index.js" ]]; then
  qemu_ready=true
  echo "Using cached QEMU-Wasm and terminal dependencies"
fi

if [[ "$qemu_ready" != true ]]; then
  rm -rf "$out_dir/qemu" "$out_dir/vendor"
  mkdir -p "$out_dir/qemu" "$out_dir/vendor"
  if [[ -d "$qemu_dir/.git" ]]; then
    git -C "$qemu_dir" fetch --filter=blob:none origin
  else
    git clone --filter=blob:none https://github.com/ktock/qemu-wasm.git "$qemu_dir"
  fi
  git -C "$qemu_dir" checkout --detach --force "$QEMU_WASM_COMMIT"
  git -C "$qemu_dir" reset --hard "$QEMU_WASM_COMMIT"
  if [[ "${ARGONDASH_MT7981_ONLY:-0}" == 1 ]]; then
    bash "${repo_root}/web/mt7981/prepare.sh" "$qemu_dir"
  fi
# The browser's in-memory filesystem has no POSIX ownership or nofollow chmod.
python3 - "$qemu_dir/hw/9pfs/9p-local.c" <<'PY'
from pathlib import Path
import sys
path = Path(sys.argv[1])
source = path.read_text()
marker = """local_set_cred_passthrough(FsContext *fs_ctx, int dirfd,
                                      const char *name, FsCred *credp)
{
"""
if source.count(marker) != 1:
    raise SystemExit("Unexpected QEMU 9P credential handler")
source = source.replace(marker, marker + """    if ((fs_ctx->export_flags & V9FS_SEC_MASK) == V9FS_SM_NONE) {
        return 0;
    }
""", 1)
marker = """static int local_utimensat(FsContext *s, V9fsPath *fs_path,
                           const struct timespec *buf)
{
"""
if source.count(marker) != 1:
    raise SystemExit("Unexpected QEMU 9P timestamp handler")
source = source.replace(marker, marker + """    if ((s->export_flags & V9FS_SEC_MASK) == V9FS_SM_NONE) {
        return 0;
    }
""", 1)
path.write_text(source)
PY
# zlib.net does not reliably serve the archived tarball to CI; use the upstream GitHub release.
python3 - "$qemu_dir/Dockerfile" <<'PY'
from pathlib import Path
import sys

dockerfile = Path(sys.argv[1])
text = dockerfile.read_text()
old = "RUN curl -Ls https://zlib.net/zlib-$ZLIB_VERSION.tar.xz | tar xJC /zlib --strip-components=1"
new = "RUN curl -fsSL https://github.com/madler/zlib/releases/download/v$ZLIB_VERSION/zlib-$ZLIB_VERSION.tar.gz | tar xzC /zlib --strip-components=1"
if old not in text:
    raise SystemExit("Pinned QEMU-Wasm Dockerfile no longer has the expected zlib download line")
text = text.replace(old, new, 1)
old = "RUN npm i xterm-pty@v0.10.1"
new = "RUN npm i xterm-pty@v0.10.1 xterm@5.3.0"
if old not in text:
    raise SystemExit("Pinned QEMU-Wasm Dockerfile no longer has the expected xterm-pty install line")
dockerfile.write_text(text.replace(old, new, 1))
old = "RUN git checkout $FFI_VERSION\n"
new = old + """RUN sed -i 's|  var result = CALL_FUNCTION_POINTER(fn, args);|  var result; try { var callTarget = getWasmTableEntry(fn); var callArgs = callTarget.length === 16 ? args.map(function (value) { return typeof value === "number" ? BigInt(value) : value; }) : args; if (callTarget.length === 16) while (callArgs.length < 16) callArgs.push(BigInt(0)); result = callTarget.apply(null, callArgs); } catch (error) { if (error === Infinity) { throw error; } else { if (!(error instanceof Error)) throw error; throw new Error("LIBFFI_CALL_DIAGNOSTIC " + JSON.stringify({ fn: fn, rtype: rtype_id, nargs: nargs, nfixedargs: nfixedargs, argTypes: Array.from({length: nfixedargs}, (_, i) => FFI_TYPE__TYPEID(DEREF_U32(arg_types_ptr, i))), args: args.map(function (value) { return typeof value + ":" + String(value); }), errorType: typeof error, error: String(error), errorKeys: Object.getOwnPropertyNames(Object(error)), stack: error ? error.stack : null }) ); } }|' /libffi/src/wasm32/ffi.c && grep -Fq 'LIBFFI_CALL_DIAGNOSTIC' /libffi/src/wasm32/ffi.c\n"""
if new == old:
    raise SystemExit("Pinned QEMU-Wasm Dockerfile no longer has the expected libffi checkout line")
dockerfile.write_text(text.replace(old, new, 1))
PY
python3 - "$qemu_dir/configs/devices/arm-softmmu/default.mak" <<'PY'
from pathlib import Path
import re
import sys

config = Path(sys.argv[1])
text = config.read_text()
marker = "# These are selected by default when TCG is enabled, uncomment them to\n# keep out of the build.\n"
if marker not in text:
    raise SystemExit("Pinned QEMU ARM device profile no longer has the expected default-board list")
prefix, board_defaults = text.split(marker, 1)
board_defaults, disabled = re.subn(r"(?m)^# (CONFIG_[A-Z0-9_]+)=n$", r"\1=n", board_defaults)
if disabled < 20:
    raise SystemExit(f"Expected to disable unused 32-bit ARM boards, found {disabled}")
config.write_text(prefix + marker + board_defaults)
print(f"Disabled {disabled} unused 32-bit ARM boards; kept the ARM64 virt machine")
PY
python3 - "$qemu_dir/configs/devices/aarch64-softmmu/default.mak" <<'PY'
from pathlib import Path
import re
import sys

config = Path(sys.argv[1])
text = config.read_text()
for symbol in ("CONFIG_XLNX_ZYNQMP_ARM", "CONFIG_XLNX_VERSAL"):
    setting = f"{symbol}=n"
    active = re.compile(rf"(?m)^{re.escape(setting)}$")
    commented = re.compile(rf"(?m)^# {re.escape(setting)}$")
    if not active.search(text):
        if not commented.search(text):
            raise SystemExit(f"Pinned QEMU AArch64 profile is missing # {setting}")
        text = commented.sub(setting, text, count=1)
config.write_text(text)
print("Disabled unused Xilinx ARM boards")
PY
python3 - "$qemu_dir/meson.build" <<'PY'
from pathlib import Path
import sys

meson = Path(sys.argv[1])
text = meson.read_text()
old = "has_int128_type = cc.compiles('''"
new = "has_int128_type = targetos != 'emscripten' and cc.compiles('''"
if new not in text:
    if old not in text:
        raise SystemExit("Pinned QEMU-Wasm Meson file no longer has the expected int128 probe")
    text = text.replace(old, new, 1)
    meson.write_text(text)
print("Disabled libffi int128 support for Emscripten to avoid its unsupported 128-bit JS bridge")
PY
# GLib's two-argument list comparators need adapters for Wasm's strict ABI.
python3 - "$qemu_dir/Dockerfile" "$repo_root/web/patch-glib-wasm.py" <<'PY'
from pathlib import Path
import base64, sys
dockerfile, patch = map(Path, sys.argv[1:])
source = dockerfile.read_text()
marker = "RUN curl -Lks https://download.gnome.org/sources/glib/${GLIB_MINOR_VERSION}/glib-$GLIB_VERSION.tar.xz | tar xJC /glib --strip-components=1"
if source.count(marker) != 1:
    raise SystemExit("Pinned GLib extraction step not found")
encoded = base64.b64encode(patch.read_bytes()).decode("ascii")
dockerfile.write_text(source.replace(marker, marker + "\nRUN echo " + encoded + " | base64 -d | python3 - /glib", 1))
PY
if [[ "${GITHUB_ACTIONS:-false}" == 'true' ]]; then
  docker buildx build --cache-from type=gha --cache-to type=gha,mode=max --load \
    -t argondash-qemu-wasm - < "$qemu_dir/Dockerfile"
else
  docker build -t argondash-qemu-wasm - < "$qemu_dir/Dockerfile"
fi
docker run --rm -d --name "$builder_name" -v "$qemu_dir:/qemu" argondash-qemu-wasm
cleanup() { docker rm -f "$builder_name" >/dev/null 2>&1 || true; }
trap cleanup EXIT

extra_cflags='-O3  -Wno-error=unused-command-line-argument -matomics -mbulk-memory -DNDEBUG -DG_DISABLE_ASSERT -D_GNU_SOURCE -sASYNCIFY=1 -pthread -sPROXY_TO_PTHREAD=1 -sFORCE_FILESYSTEM -sALLOW_TABLE_GROWTH -sTOTAL_MEMORY=2300MB -sWASM_BIGINT -sSUPPORT_LONGJMP=emscripten -sMALLOC=mimalloc --js-library=/build/node_modules/xterm-pty/emscripten-pty.js -sEXPORT_ES6=1 -sASYNCIFY_IMPORTS=ffi_call_js'
docker exec -e EXTRA_CFLAGS="$extra_cflags" "$builder_name" sh -ec '
  emconfigure /qemu/configure --static --target-list=aarch64-softmmu --cpu=wasm32 --cross-prefix= \
    --without-default-features --enable-system --with-coroutine=fiber --enable-virtfs \
    --extra-cflags="$EXTRA_CFLAGS" --extra-cxxflags="$EXTRA_CFLAGS" \
    --extra-ldflags=" -O3 -sASSERTIONS=0 -pthread -sPROXY_TO_PTHREAD=1 -sWASM_BIGINT -sASYNCIFY=1 -sSUPPORT_LONGJMP=emscripten -sEXPORTED_RUNTIME_METHODS=getTempRet0,setTempRet0,addFunction,removeFunction,TTY,FS,callMain -sEXPORTED_FUNCTIONS=_main,_setThrew"
  emmake make -j4 qemu-system-aarch64
'
  docker cp "$builder_name:/build/qemu-system-aarch64" "$out_dir/qemu/qemu.js"
  docker cp "$builder_name:/qemu/pc-bios/efi-virtio.rom" "$out_dir/qemu/efi-virtio.rom"
  docker cp "$builder_name:/build/node_modules/xterm" "$out_dir/vendor/xterm"
  docker cp "$builder_name:/build/node_modules/xterm-pty" "$out_dir/vendor/xterm-pty"
  for suffix in wasm worker.js data; do
    if docker cp "$builder_name:/build/qemu-system-aarch64.${suffix}" "$out_dir/qemu/qemu-system-aarch64.${suffix}" 2>/dev/null; then
      :
    fi
  done
  printf "%s\n" "fpcast-bigint-sjlj-v19" > "$out_dir/qemu/.complete"
fi

if [[ "${ARGONDASH_MT7981_ONLY:-0}" == 1 ]]; then
  echo "Experimental MT7981 WebAssembly compilation completed"
  exit 0
fi

get_latest_release_json() {
  local auth_args=()
  if [[ -n "${GH_TOKEN:-}" ]]; then
    auth_args=(-H "Authorization: Bearer ${GH_TOKEN}" -H "Accept: application/vnd.github+json")
  fi
  curl --fail --silent --show-error --location "${auth_args[@]}" \
    "https://api.github.com/repos/evoll/$1/releases/latest"
}
theme_release="$(get_latest_release_json luci-theme-argondash)"
config_release="$(get_latest_release_json luci-app-argondash-config)"
theme_tag="$(jq -r '.tag_name' <<<"$theme_release")"
config_tag="$(jq -r '.tag_name' <<<"$config_release")"
if [[ "$theme_tag" != "$config_tag" ]]; then
  echo "ArgonDash theme and configurator releases are out of sync: $theme_tag vs $config_tag" >&2
  exit 1
fi
if [[ -n "${ARGONDASH_EXPECTED_TAG:-}" && "$theme_tag" != "$ARGONDASH_EXPECTED_TAG" ]]; then
  echo "ArgonDash latest release changed while preparing the guest cache: expected $ARGONDASH_EXPECTED_TAG, found $theme_tag" >&2
  exit 1
fi

build_release() {
  local series="$1" version="$2" suffix archive theme_pattern config_pattern
  local release_dir="$work_dir/imagebuilder-$series" imagebuilder_url packages_dir
  local theme_package config_package theme_ru config_ru kernel rootfs
  local guest_packages cached_manifest="$out_dir/openwrt/$series/manifest.json"
  if [[ -s "$out_dir/openwrt/$series/kernel.bin" && -s "$out_dir/openwrt/$series/rootfs.ext4.gz" && -s "$cached_manifest" ]] && \
     jq -e --arg series "$series" --arg release "$version" --arg theme "$theme_tag" --arg config "$config_tag" \
       '.series == $series and .release == $release and .theme == $theme and .configurator == $config and .profile == "xiaomi_mi-router-ax3000t" and .bridgeProtocol == 3 and .dashboard == true' "$cached_manifest" >/dev/null; then
    echo "Using cached OpenWrt $series guest image ($version, $theme_tag)"
    return 0
  fi
  rm -rf "$out_dir/openwrt/$series"
  guest_packages="coreutils-base64 curl luci luci-mod-dashboard luci-i18n-base-ru luci-theme-argondash luci-app-argondash-config luci-i18n-argondash-ru luci-i18n-argondash-config-ru kmod-9pnet kmod-fs-9p"
  if [[ "$series" != '23.05' ]]; then
    guest_packages+=' kmod-9pvirtio'
  fi
  if [[ "$series" == '25.12' ]]; then
    suffix='apk'
    theme_pattern='^luci-theme-argondash-.*-25\.12\.x_.*\.apk$'
    config_pattern='^luci-app-argondash-config-.*-25\.12\.x_.*\.apk$'
    theme_ru_pattern='^luci-i18n-argondash-ru-.*-25\.12\.x_.*\.apk$'
    config_ru_pattern='^luci-i18n-argondash-config-ru-.*-25\.12\.x_.*\.apk$'
  else
    suffix='ipk'
    theme_pattern="^luci-theme-argondash_.*-${series}\\.x_.*\\.ipk$"
    config_pattern="^luci-app-argondash-config_.*-${series}\\.x_.*\\.ipk$"
    theme_ru_pattern="^luci-i18n-argondash-ru_.*-${series}\\.x_.*\\.ipk$"
    config_ru_pattern="^luci-i18n-argondash-config-ru_.*-${series}\\.x_.*\\.ipk$"
  fi

  imagebuilder_url="https://downloads.openwrt.org/releases/${version}/targets/armsr/armv8/openwrt-imagebuilder-${version}-armsr-armv8.Linux-x86_64.tar.zst"
  if [[ "$series" == '23.05' ]]; then
    archive='tar.xz'
    imagebuilder_url="${imagebuilder_url%.tar.zst}.tar.xz"
  else
    archive='tar.zst'
  fi
  rm -rf "$release_dir"
  mkdir -p "$release_dir"
  curl --fail --location --retry 4 --retry-all-errors "$imagebuilder_url" -o "$work_dir/imagebuilder.$archive"
  if [[ "$archive" == 'tar.xz' ]]; then
    tar -xJf "$work_dir/imagebuilder.$archive" -C "$release_dir" --strip-components=1
  else
    tar --zstd -xf "$work_dir/imagebuilder.$archive" -C "$release_dir" --strip-components=1
  fi
  packages_dir="$release_dir/packages"

  theme_package="$(jq -r --arg re "$theme_pattern" '.assets[] | select(.name | test($re)) | .browser_download_url' <<<"$theme_release" | head -n1)"
  config_package="$(jq -r --arg re "$config_pattern" '.assets[] | select(.name | test($re)) | .browser_download_url' <<<"$config_release" | head -n1)"
  theme_ru="$(jq -r --arg re "$theme_ru_pattern" '.assets[] | select(.name | test($re)) | .browser_download_url' <<<"$theme_release" | head -n1)"
  config_ru="$(jq -r --arg re "$config_ru_pattern" '.assets[] | select(.name | test($re)) | .browser_download_url' <<<"$config_release" | head -n1)"
  for package_url in "$theme_package" "$config_package" "$theme_ru" "$config_ru"; do
    [[ -n "$package_url" && "$package_url" != 'null' ]] || { echo "No matching ArgonDash $suffix asset for OpenWrt $series" >&2; return 1; }
    curl --fail --location --retry 4 --retry-all-errors "$package_url" -o "$packages_dir/${package_url##*/}"
  done

  if [[ "$suffix" == 'apk' ]]; then
    apk_tool="$release_dir/staging_dir/host/bin/apk"
    [[ -x "$apk_tool" ]] || { echo "ImageBuilder APK tool missing: $apk_tool" >&2; return 1; }
    for pkgfile in "$packages_dir"/*.apk; do
      [[ -f "$pkgfile" ]] || continue
      read -r package_name package_version < <(
        "$apk_tool" adbdump "$pkgfile" | awk '
          /^info:/ { in_info = 1; next }
          /^[^[:space:]]/ { in_info = 0 }
          in_info && $1 == "name:" { package_name = $2 }
          in_info && $1 == "version:" { package_version = $2 }
          END { print package_name, package_version }
        '
      )
      [[ -n "$package_name" && -n "$package_version" ]] || {
        echo "Could not read APK name/version: $pkgfile" >&2
        return 1
      }
      canonical_path="$packages_dir/$package_name-$package_version.apk"
      if [[ "$canonical_path" != "$pkgfile" ]]; then
        [[ ! -e "$canonical_path" ]] || { echo "Duplicate APK package target: $canonical_path" >&2; return 1; }
        mv "$pkgfile" "$canonical_path"
        echo "Renamed APK for ImageBuilder: ${pkgfile##*/} -> ${canonical_path##*/}"
      fi
    done
  fi

  local guest_files="$release_dir/argondash-files"
  mkdir -p "$guest_files"
  cp -a "$repo_root/web/files/." "$guest_files/"
  mkdir -p "$guest_files/www/luci-static/argondash"
  printf '%s\n' "${theme_tag#v}" > "$guest_files/www/luci-static/argondash/version"
  chmod 0755 "$guest_files/etc/init.d/boot"
  chmod 0755 "$guest_files/etc/init.d/argondash-webbridge" "$guest_files/usr/libexec/argondash-webbridge"
  chmod 0755 "$guest_files/etc/uci-defaults/90-argondash-demo-http"
  mkdir -p "$guest_files/etc/rc.d"
  ln -sfn ../init.d/argondash-webbridge "$guest_files/etc/rc.d/S51argondash-webbridge"

  PATH="/usr/local/bin:/usr/bin:/bin:$PATH" make -C "$release_dir" image PROFILE=generic \
    PACKAGES="$guest_packages" \
    FILES="$guest_files"

  kernel="$(find "$release_dir/bin/targets/armsr/armv8" -maxdepth 1 -name "openwrt-${version}-armsr-armv8-generic-kernel.bin" -print -quit)"
  rootfs="$(find "$release_dir/bin/targets/armsr/armv8" -maxdepth 1 -name "openwrt-${version}-armsr-armv8-generic-ext4-rootfs.img.gz" -print -quit)"
  [[ -s "$kernel" && -s "$rootfs" ]] || { echo "ImageBuilder did not produce the ARMv8 kernel/rootfs for $series" >&2; return 1; }
  mkdir -p "$out_dir/openwrt/$series"
  # Use the real Xiaomi profile's userspace with the ARM virt kernel and its
  # matching 9P modules. A MT7981 kernel cannot boot on QEMU's virt machine.
  local xbuilder="$work_dir/xiaomi-$series" xarchive="$work_dir/xiaomi-$series.$archive"
  local xurl="https://downloads.openwrt.org/releases/${version}/targets/mediatek/filogic/openwrt-imagebuilder-${version}-mediatek-filogic.Linux-x86_64.${archive}"
  local xwork="$work_dir/xiaomi-root-$series"
  sudo rm -rf "$xbuilder" "$xwork"
  mkdir -p "$xbuilder" "$xwork"
  curl --fail --location --retry 4 --retry-all-errors "$xurl" -o "$xarchive"
  if [[ "$archive" == 'tar.xz' ]]; then
    tar -xJf "$xarchive" -C "$xbuilder" --strip-components=1
  else
    tar --zstd -xf "$xarchive" -C "$xbuilder" --strip-components=1
  fi
  local pkg
  for pkg in "$packages_dir"/luci-theme-argondash*."$suffix" "$packages_dir"/luci-app-argondash-config*."$suffix" \
      "$packages_dir"/luci-i18n-argondash-ru*."$suffix" "$packages_dir"/luci-i18n-argondash-config-ru*."$suffix"; do
    [[ -f "$pkg" ]] || { echo "Missing ArgonDash package: $pkg" >&2; return 1; }
    cp "$pkg" "$xbuilder/packages/"
  done
  local xpackages="coreutils-base64 curl luci luci-mod-dashboard luci-i18n-base-ru luci-theme-argondash luci-app-argondash-config luci-i18n-argondash-ru luci-i18n-argondash-config-ru -kmod-mt7915e -kmod-mt7981-firmware -mt7981-wo-firmware"
  PATH="/usr/local/bin:/usr/bin:/bin:$PATH" make -C "$xbuilder" image PROFILE=xiaomi_mi-router-ax3000t \
    PACKAGES="$xpackages" FILES="$guest_files"
  local sysupgrade
  sysupgrade="$(find "$xbuilder/bin/targets/mediatek/filogic" -maxdepth 1 -name 'openwrt-*-xiaomi_mi-router-ax3000t-squashfs-sysupgrade.bin' -print -quit)"
  [[ -s "$sysupgrade" ]] || { echo "Xiaomi sysupgrade archive missing for $series" >&2; return 1; }
  local root_entry
  root_entry="$(tar -tf "$sysupgrade" | grep -E '^sysupgrade-[^/]+/root$' | head -n1)"
  [[ -n "$root_entry" ]] || { echo "Xiaomi root filesystem missing" >&2; return 1; }
  tar -xOf "$sysupgrade" "$root_entry" > "$xwork/root.squashfs"
  sudo unsquashfs -no-progress -d "$xwork/root" "$xwork/root.squashfs"
  gzip -dc "$rootfs" > "$xwork/virt.ext4"
  mkdir -p "$xwork/virt"
  sudo debugfs -R "rdump /lib/modules $xwork/virt" "$xwork/virt.ext4"
  sudo debugfs -R "rdump /etc/modules.d $xwork/virt" "$xwork/virt.ext4" || true
  sudo debugfs -R "rdump /etc/modules-boot.d $xwork/virt" "$xwork/virt.ext4" || true
  [[ -d "$xwork/virt/modules" ]] || { echo "Missing matching ARM virt kernel modules" >&2; return 1; }
  sudo rm -rf "$xwork/root/lib/modules" "$xwork/root/etc/modules.d" "$xwork/root/etc/modules-boot.d"
  sudo cp -a "$xwork/virt/modules" "$xwork/root/lib/"
  for pkg in modules.d modules-boot.d; do
    if [[ -d "$xwork/virt/$pkg" ]]; then sudo cp -a "$xwork/virt/$pkg" "$xwork/root/etc/"; fi
  done
  # Hardware-specific services from the Xiaomi image cannot run on QEMU virt.
  # Keep the LuCI service stack and the 9P bridge, and skip board discovery.
  sudo python3 - "$xwork/root" <<'PYGUEST'
from pathlib import Path
import sys
root = Path(sys.argv[1])
# OpenWrt 23.05/24.10 use opkg; 25.12 uses apk.
databases = [root / "usr/lib/opkg/status", root / "lib/apk/db/installed"]
installed = any(
    db.is_file() and any(line in ("Package: luci-mod-dashboard", "P:luci-mod-dashboard")
                         for line in db.read_text(errors="replace").splitlines())
    for db in databases
)
assert installed, "luci-mod-dashboard missing from Xiaomi root filesystem"
keep = {"S10boot", "S10system", "S11sysctl", "S12log", "S12rpcd", "S50uhttpd", "S51argondash-webbridge"}
rc = root / "etc/rc.d"
for entry in rc.iterdir():
    if entry.name not in keep and entry.is_symlink():
        entry.unlink()
assert all((rc / name).is_symlink() for name in keep), "Missing required guest service"
# Reserve the serial port for the snapshot gate and optional console.
inittab = root / "etc/inittab"
lines = inittab.read_text().splitlines(keepends=True)
inittab.write_text("".join(line for line in lines if ":askconsole:" not in line and ":askfirst:" not in line))

PYGUEST
  # The demo is a writable ext4 filesystem. Preserve ownership and symlinks.
  truncate -s 128M "$xwork/demo.ext4"
  sudo mke2fs -q -t ext4 -F -O '^metadata_csum,^64bit,^orphan_file' -d "$xwork/root" "$xwork/demo.ext4"
  gzip -n -1 -c "$xwork/demo.ext4" > "$xwork/demo.ext4.gz"
  install -m 0644 "$kernel" "$out_dir/openwrt/$series/kernel.bin"
  install -m 0644 "$xwork/demo.ext4.gz" "$out_dir/openwrt/$series/rootfs.ext4.gz"
  sudo rm -rf "$xbuilder" "$xwork"
  rm -f "$out_dir/openwrt/$series/luci-static.tar.gz"
  jq -n --arg series "$series" --arg release "$version" --arg theme "$theme_tag" --arg config "$config_tag" \
    '{series:$series,release:$release,theme:$theme,configurator:$config,profile:"xiaomi_mi-router-ax3000t",kernelTarget:"armsr/armv8",bridgeProtocol:3,dashboard:true}' > "$out_dir/openwrt/$series/manifest.json"
}

build_release 23.05 "$OPENWRT_2305"
build_release 24.10 "$OPENWRT_2410"
build_release 25.12 "$OPENWRT_2512"

# Serve immutable LuCI files without making each browser request traverse the guest.
extract_luci_static() {
  local series="$1" directory="$out_dir/openwrt/$1" scratch
  if [[ -s "$directory/luci-static.tar.gz" ]]; then
    echo "Using cached LuCI static archive for $series"
    return
  fi
  scratch="$(mktemp -d "$work_dir/static-$series.XXXXXX")"
  gzip -dc "$directory/rootfs.ext4.gz" > "$scratch/rootfs.ext4"
  mkdir "$scratch/www"
  debugfs -R "rdump /www/luci-static $scratch/www" "$scratch/rootfs.ext4"
  if [[ ! -s "$scratch/www/luci-static/argondash/css/cascade.css" ]]; then
    echo "ArgonDash stylesheet missing from extracted OpenWrt $series" >&2
    return 1
  fi
  tar --format=ustar -czf "$directory/luci-static.tar.gz" -C "$scratch/www/luci-static" .
  rm -rf "$scratch"
}
for series in 23.05 24.10 25.12; do
  extract_luci_static "$series"
done

cat > "$out_dir/manifest.json" <<EOF
{
  "architecture": "armsr/armv8",
  "profile": "xiaomi_mi-router-ax3000t",
  "profileSource": "mediatek/filogic",
  "qemuWasmCommit": "$QEMU_WASM_COMMIT",
  "theme": "$theme_tag",
  "configurator": "$config_tag",
  "releases": {
    "23.05": "$OPENWRT_2305",
    "24.10": "$OPENWRT_2410",
    "25.12": "$OPENWRT_2512"
  }
}
EOF

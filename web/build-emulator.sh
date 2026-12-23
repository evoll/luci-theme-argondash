#!/usr/bin/env bash
set -Eeuo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
source "${repo_root}/web/versions.env"
work_dir="${RUNNER_TEMP:-${TMPDIR:-/tmp}}/argondash-wasm-build"
out_dir="${repo_root}/web/assets"
qemu_dir="${work_dir}/qemu-wasm"
builder_name="argondash-qemu-wasm-builder"

mkdir -p "$work_dir" "$out_dir"
rm -rf "$out_dir/openwrt"
mkdir -p "$out_dir/openwrt"
qemu_ready=false
if [[ -f "$out_dir/qemu/.complete" && -s "$out_dir/qemu/qemu.js" && -s "$out_dir/qemu/qemu-system-aarch64.wasm" && \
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
# Upstream QEMU disables __int128 detection on Emscripten: libffi cannot marshal
# these values through the browser JS boundary and otherwise crashes at runtime.
python3 - "$qemu_dir/meson.build" <<'PY'
from pathlib import Path
import sys

meson = Path(sys.argv[1])
text = meson.read_text()
old = "has_int128_type = cc.compiles('''\n  __int128_t a;\n  __uint128_t b;\n  int main(void) { b = a; }''')"
new = "has_int128_type = false"
if new not in text:
    if old not in text:
        raise SystemExit("Pinned QEMU meson.build no longer has the expected int128 probe")
    text = text.replace(old, new, 1)
    meson.write_text(text)
    print("Disabled QEMU __int128 detection on Emscripten to avoid libffi BigInt crashes")
else:
    print("QEMU Emscripten __int128 workaround is already present")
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
if [[ "${GITHUB_ACTIONS:-false}" == 'true' ]]; then
  docker buildx build --cache-from type=gha --cache-to type=gha,mode=max --load \
    -t argondash-qemu-wasm - < "$qemu_dir/Dockerfile"
else
  docker build -t argondash-qemu-wasm - < "$qemu_dir/Dockerfile"
fi
docker run --rm -d --name "$builder_name" -v "$qemu_dir:/qemu" argondash-qemu-wasm
cleanup() { docker rm -f "$builder_name" >/dev/null 2>&1 || true; }
trap cleanup EXIT

extra_cflags='-O3 -Wno-error=unused-command-line-argument -matomics -mbulk-memory -DNDEBUG -DG_DISABLE_ASSERT -D_GNU_SOURCE -sASYNCIFY=1 -pthread -sPROXY_TO_PTHREAD=1 -sFORCE_FILESYSTEM -sALLOW_TABLE_GROWTH -sTOTAL_MEMORY=2300MB -sWASM_BIGINT -sMALLOC=mimalloc --js-library=/build/node_modules/xterm-pty/emscripten-pty.js -sEXPORT_ES6=1 -sASYNCIFY_IMPORTS=ffi_call_js -sEMULATE_FUNCTION_POINTER_CASTS=1'
docker exec -e EXTRA_CFLAGS="$extra_cflags" "$builder_name" sh -ec '
  emconfigure /qemu/configure --static --target-list=aarch64-softmmu --cpu=wasm32 --cross-prefix= \
    --without-default-features --enable-system --enable-tcg-interpreter --with-coroutine=fiber --enable-virtfs \
    --extra-cflags="$EXTRA_CFLAGS" --extra-cxxflags="$EXTRA_CFLAGS" \
    --extra-ldflags="-sEMULATE_FUNCTION_POINTER_CASTS=1 -sEXPORTED_RUNTIME_METHODS=getTempRet0,setTempRet0,addFunction,removeFunction,TTY,FS"
  if grep -Eq "^#define CONFIG_INT128(_TYPE)? 1$" /build/config-host.h; then
    echo "QEMU int128 support is still enabled in the generated Emscripten configuration" >&2
    grep -E "^#define CONFIG_INT128(_TYPE)? 1$" /build/config-host.h >&2
    exit 1
  fi
  echo "Generated QEMU int128 configuration:"
  grep -E "^#define CONFIG_INT128(_TYPE)? 1$" /build/config-host.h || echo "CONFIG_INT128_TYPE and CONFIG_INT128 are disabled"
  emmake make -j2 qemu-system-aarch64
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
  touch "$out_dir/qemu/.complete"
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

build_release() {
  local series="$1" version="$2" suffix archive theme_pattern config_pattern
  local release_dir="$work_dir/imagebuilder-$series" imagebuilder_url packages_dir
  local theme_package config_package theme_ru config_ru kernel rootfs
  local guest_packages
  guest_packages="curl luci luci-ssl luci-i18n-base-ru luci-theme-argondash luci-app-argondash-config luci-i18n-argondash-ru luci-i18n-argondash-config-ru kmod-9pnet kmod-fs-9p"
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

  PATH="/usr/local/bin:/usr/bin:/bin:$PATH" make -C "$release_dir" image PROFILE=generic \
    PACKAGES="$guest_packages" \
    FILES="$repo_root/web/files"

  kernel="$(find "$release_dir/bin/targets/armsr/armv8" -maxdepth 1 -name "openwrt-${version}-armsr-armv8-generic-kernel.bin" -print -quit)"
  rootfs="$(find "$release_dir/bin/targets/armsr/armv8" -maxdepth 1 -name "openwrt-${version}-armsr-armv8-generic-ext4-rootfs.img.gz" -print -quit)"
  [[ -s "$kernel" && -s "$rootfs" ]] || { echo "ImageBuilder did not produce the ARMv8 kernel/rootfs for $series" >&2; return 1; }
  mkdir -p "$out_dir/openwrt/$series"
  install -m 0644 "$kernel" "$out_dir/openwrt/$series/kernel.bin"
  install -m 0644 "$rootfs" "$out_dir/openwrt/$series/rootfs.ext4.gz"
  jq -n --arg series "$series" --arg release "$version" --arg theme "$theme_tag" --arg config "$config_tag" \
    '{series:$series,release:$release,theme:$theme,configurator:$config}' > "$out_dir/openwrt/$series/manifest.json"
}

build_release 23.05 "$OPENWRT_2305"
build_release 24.10 "$OPENWRT_2410"
build_release 25.12 "$OPENWRT_2512"

cat > "$out_dir/manifest.json" <<EOF
{
  "architecture": "armsr/armv8",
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
 /build/config-host.h; then
    echo "QEMU int128 support is still enabled in the generated Emscripten configuration" >&2
    grep -E '^#define CONFIG_INT128(_TYPE)? 1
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
  touch "$out_dir/qemu/.complete"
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

build_release() {
  local series="$1" version="$2" suffix archive theme_pattern config_pattern
  local release_dir="$work_dir/imagebuilder-$series" imagebuilder_url packages_dir
  local theme_package config_package theme_ru config_ru kernel rootfs
  local guest_packages
  guest_packages="curl luci luci-ssl luci-i18n-base-ru luci-theme-argondash luci-app-argondash-config luci-i18n-argondash-ru luci-i18n-argondash-config-ru kmod-9pnet kmod-fs-9p"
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

  PATH="/usr/local/bin:/usr/bin:/bin:$PATH" make -C "$release_dir" image PROFILE=generic \
    PACKAGES="$guest_packages" \
    FILES="$repo_root/web/files"

  kernel="$(find "$release_dir/bin/targets/armsr/armv8" -maxdepth 1 -name "openwrt-${version}-armsr-armv8-generic-kernel.bin" -print -quit)"
  rootfs="$(find "$release_dir/bin/targets/armsr/armv8" -maxdepth 1 -name "openwrt-${version}-armsr-armv8-generic-ext4-rootfs.img.gz" -print -quit)"
  [[ -s "$kernel" && -s "$rootfs" ]] || { echo "ImageBuilder did not produce the ARMv8 kernel/rootfs for $series" >&2; return 1; }
  mkdir -p "$out_dir/openwrt/$series"
  install -m 0644 "$kernel" "$out_dir/openwrt/$series/kernel.bin"
  install -m 0644 "$rootfs" "$out_dir/openwrt/$series/rootfs.ext4.gz"
  jq -n --arg series "$series" --arg release "$version" --arg theme "$theme_tag" --arg config "$config_tag" \
    '{series:$series,release:$release,theme:$theme,configurator:$config}' > "$out_dir/openwrt/$series/manifest.json"
}

build_release 23.05 "$OPENWRT_2305"
build_release 24.10 "$OPENWRT_2410"
build_release 25.12 "$OPENWRT_2512"

cat > "$out_dir/manifest.json" <<EOF
{
  "architecture": "armsr/armv8",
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
 /build/config-host.h >&2
    exit 1
  fi
  echo "Generated QEMU int128 configuration:"
  grep -E '^#define CONFIG_INT128(_TYPE)? 1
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
  touch "$out_dir/qemu/.complete"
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

build_release() {
  local series="$1" version="$2" suffix archive theme_pattern config_pattern
  local release_dir="$work_dir/imagebuilder-$series" imagebuilder_url packages_dir
  local theme_package config_package theme_ru config_ru kernel rootfs
  local guest_packages
  guest_packages="curl luci luci-ssl luci-i18n-base-ru luci-theme-argondash luci-app-argondash-config luci-i18n-argondash-ru luci-i18n-argondash-config-ru kmod-9pnet kmod-fs-9p"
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

  PATH="/usr/local/bin:/usr/bin:/bin:$PATH" make -C "$release_dir" image PROFILE=generic \
    PACKAGES="$guest_packages" \
    FILES="$repo_root/web/files"

  kernel="$(find "$release_dir/bin/targets/armsr/armv8" -maxdepth 1 -name "openwrt-${version}-armsr-armv8-generic-kernel.bin" -print -quit)"
  rootfs="$(find "$release_dir/bin/targets/armsr/armv8" -maxdepth 1 -name "openwrt-${version}-armsr-armv8-generic-ext4-rootfs.img.gz" -print -quit)"
  [[ -s "$kernel" && -s "$rootfs" ]] || { echo "ImageBuilder did not produce the ARMv8 kernel/rootfs for $series" >&2; return 1; }
  mkdir -p "$out_dir/openwrt/$series"
  install -m 0644 "$kernel" "$out_dir/openwrt/$series/kernel.bin"
  install -m 0644 "$rootfs" "$out_dir/openwrt/$series/rootfs.ext4.gz"
  jq -n --arg series "$series" --arg release "$version" --arg theme "$theme_tag" --arg config "$config_tag" \
    '{series:$series,release:$release,theme:$theme,configurator:$config}' > "$out_dir/openwrt/$series/manifest.json"
}

build_release 23.05 "$OPENWRT_2305"
build_release 24.10 "$OPENWRT_2410"
build_release 25.12 "$OPENWRT_2512"

cat > "$out_dir/manifest.json" <<EOF
{
  "architecture": "armsr/armv8",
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
 /build/config-host.h || echo "CONFIG_INT128_TYPE and CONFIG_INT128 are disabled"
  emmake make -j2 qemu-system-aarch64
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
  touch "$out_dir/qemu/.complete"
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

build_release() {
  local series="$1" version="$2" suffix archive theme_pattern config_pattern
  local release_dir="$work_dir/imagebuilder-$series" imagebuilder_url packages_dir
  local theme_package config_package theme_ru config_ru kernel rootfs
  local guest_packages
  guest_packages="curl luci luci-ssl luci-i18n-base-ru luci-theme-argondash luci-app-argondash-config luci-i18n-argondash-ru luci-i18n-argondash-config-ru kmod-9pnet kmod-fs-9p"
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

  PATH="/usr/local/bin:/usr/bin:/bin:$PATH" make -C "$release_dir" image PROFILE=generic \
    PACKAGES="$guest_packages" \
    FILES="$repo_root/web/files"

  kernel="$(find "$release_dir/bin/targets/armsr/armv8" -maxdepth 1 -name "openwrt-${version}-armsr-armv8-generic-kernel.bin" -print -quit)"
  rootfs="$(find "$release_dir/bin/targets/armsr/armv8" -maxdepth 1 -name "openwrt-${version}-armsr-armv8-generic-ext4-rootfs.img.gz" -print -quit)"
  [[ -s "$kernel" && -s "$rootfs" ]] || { echo "ImageBuilder did not produce the ARMv8 kernel/rootfs for $series" >&2; return 1; }
  mkdir -p "$out_dir/openwrt/$series"
  install -m 0644 "$kernel" "$out_dir/openwrt/$series/kernel.bin"
  install -m 0644 "$rootfs" "$out_dir/openwrt/$series/rootfs.ext4.gz"
  jq -n --arg series "$series" --arg release "$version" --arg theme "$theme_tag" --arg config "$config_tag" \
    '{series:$series,release:$release,theme:$theme,configurator:$config}' > "$out_dir/openwrt/$series/manifest.json"
}

build_release 23.05 "$OPENWRT_2305"
build_release 24.10 "$OPENWRT_2410"
build_release 25.12 "$OPENWRT_2512"

cat > "$out_dir/manifest.json" <<EOF
{
  "architecture": "armsr/armv8",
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

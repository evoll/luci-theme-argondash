#!/usr/bin/env python3
"""Validate the browser emulator bundle produced by build-emulator.sh."""

from __future__ import annotations

import gzip
import json
import sys
from pathlib import Path


def fail(message: str) -> None:
    raise SystemExit(f"asset check failed: {message}")


def read_versions(path: Path) -> dict[str, str]:
    values: dict[str, str] = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        key, separator, value = line.partition("=")
        if not separator:
            fail(f"invalid setting in {path}: {line}")
        values[key.strip()] = value.strip()
    return values


def read_gzip_ext4(path: Path, package_markers: tuple[bytes, ...]) -> int:
    try:
        with gzip.open(path, "rb") as image:
            first = image.read(1082)
            if len(first) < 1082 or first[1080:1082] != b"\x53\xef":
                fail(f"{path} is not an ext4 root filesystem")
            total = len(first)
            tail = b""
            found = set(marker for marker in package_markers if marker in first)
            keep = max(map(len, package_markers), default=1) - 1
            while chunk := image.read(1024 * 1024):
                total += len(chunk)
                window = tail + chunk
                found.update(marker for marker in package_markers if marker in window)
                tail = window[-keep:] if keep else b""
    except (OSError, EOFError) as error:
        fail(f"cannot decompress {path}: {error}")
    missing = set(package_markers) - found
    if missing:
        names = ", ".join(marker.decode("ascii", errors="replace").strip() for marker in sorted(missing))
        fail(f"{path} does not list required installed packages: {names}")
    return total


def main() -> None:
    repo = Path(__file__).resolve().parents[1]
    assets = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else repo / "web/assets"
    versions = read_versions(repo / "web/versions.env")
    releases = {
        "23.05": versions["OPENWRT_2305"],
        "24.10": versions["OPENWRT_2410"],
        "25.12": versions["OPENWRT_2512"],
    }

    required = (
        "qemu/qemu.js",
        "qemu/qemu-system-aarch64.wasm",
        "qemu/qemu-system-aarch64.worker.js",
        "qemu/efi-virtio.rom",
        "vendor/xterm/lib/xterm.js",
        "vendor/xterm/css/xterm.css",
        "vendor/xterm-pty/index.js",
    )
    for relative in required:
        path = assets / relative
        if not path.is_file() or path.stat().st_size == 0:
            fail(f"missing or empty generated asset: {relative}")

    bundle_manifest = json.loads((assets / "manifest.json").read_text(encoding="utf-8"))
    if bundle_manifest.get("profile") != "xiaomi_mi-router-ax3000t":
        fail("bundle does not use the Xiaomi AX3000T profile")
    if bundle_manifest.get("architecture") != "armsr/armv8":
        fail("bundle architecture is not armsr/armv8")
    if bundle_manifest.get("qemuWasmCommit") != versions["QEMU_WASM_COMMIT"]:
        fail("bundle QEMU-Wasm revision differs from web/versions.env")
    if not bundle_manifest.get("theme") or not bundle_manifest.get("configurator"):
        fail("bundle manifest is missing package versions")
    for series, release in releases.items():
        directory = assets / "openwrt" / series
        for name in ("state.mig.gz", "snapshot.ext4.gz"):
            path = directory / name
            if not path.is_file() or not path.stat().st_size:
                fail(f"OpenWrt {series} is missing {name}")
        with gzip.open(directory / "state.mig.gz", "rb") as state:
            if state.read(4) != b"QEVM":
                fail(f"OpenWrt {series} has an invalid QEMU migration stream")
        static_path = directory / "luci-static.tar.gz"
        if not static_path.is_file() or not static_path.stat().st_size:
            fail(f"OpenWrt {series} is missing the LuCI static archive")
        manifest_path = directory / "manifest.json"
        kernel_path = directory / "kernel.bin"
        rootfs_path = directory / "rootfs.ext4.gz"
        if not all(path.is_file() and path.stat().st_size for path in (manifest_path, kernel_path, rootfs_path)):
            fail(f"OpenWrt {series} is missing a non-empty image or manifest")
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        if manifest.get("series") != series or manifest.get("release") != release:
            fail(f"OpenWrt {series} manifest does not match web/versions.env")
        if manifest.get("dashboard") is not True:
            fail(f"OpenWrt {series} manifest does not confirm luci-mod-dashboard")
        if manifest.get("profile") != "xiaomi_mi-router-ax3000t":
            fail(f"OpenWrt {series} is missing the Xiaomi AX3000T profile")
        for package in ("theme", "configurator"):
            if manifest.get(package) != bundle_manifest[package]:
                fail(f"OpenWrt {series} {package} version differs from bundle manifest")
        with kernel_path.open("rb") as kernel:
            kernel.seek(0x38)
            if kernel.read(4) != b"ARM\x64":
                fail(f"OpenWrt {series} kernel is not an ARM64 Image")
        package_prefix = b"P:" if series == "25.12" else b"Package: "
        package_markers = tuple(
            package_prefix + name.encode("ascii") + b"\n"
            for name in (
                "luci-mod-dashboard",
                "luci-theme-argondash",
                "luci-app-argondash-config",
                "luci-i18n-argondash-ru",
                "luci-i18n-argondash-config-ru",
            )
        )
        expanded_size = read_gzip_ext4(rootfs_path, package_markers)
        print(f"OpenWrt {series} ({release}): ARM64 kernel, ext4 rootfs ({expanded_size:,} bytes), theme {manifest['theme']}, configurator {manifest['configurator']}")

    if bundle_manifest.get("releases") != releases:
        fail("bundle manifest release map differs from web/versions.env")
    print("QEMU-Wasm and xterm assets are present; emulator bundle manifest is consistent.")


if __name__ == "__main__":
    main()

#!/bin/sh
set -eu

repo_root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
package_version=$(sed -n 's/^PKG_VERSION:=//p' "$repo_root/Makefile" | head -n 1)
package_release=$(sed -n 's/^PKG_RELEASE:=//p' "$repo_root/Makefile" | head -n 1)
asset_version=$(cat "$repo_root/htdocs/luci-static/argondash/version")

if [ -z "$package_version" ] || [ "$asset_version" != "$package_version" ]; then
	echo "Theme version mismatch: Makefile='$package_version', asset='$asset_version'" >&2
	exit 1
fi

case "$package_release" in
	''|*[!0-9]*)
		echo "Theme package release must be numeric for OpenWrt APK compatibility: '$package_release'" >&2
		exit 1
		;;
esac

if grep -n 'echo -n' "$repo_root/root/etc/uci-defaults/30_luci-theme-argondash"; then
	echo "Theme version must ship as a package asset, not be written by uci-defaults" >&2
	exit 1
fi

echo "theme package version: $package_version"

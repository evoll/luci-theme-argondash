#!/bin/sh
set -eu

repo_root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
script="$repo_root/root/usr/libexec/rpcd/luci.argondash_wallpaper"

if [ ! -x "$script" ]; then
	echo "rpcd service script is not executable: $script" >&2
	exit 1
fi

sh -n "$script"
echo "theme rpcd script is executable and has valid shell syntax"

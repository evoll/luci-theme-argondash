#!/bin/sh
set -eu

repo_root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
if grep -R -n -E '\{%[[:space:]]*else[[:space:]]*:' "$repo_root/ucode/template"; then
	echo "Invalid ucode template directive: else must not use a colon" >&2
	exit 1
fi

echo "ucode template else directives are valid"

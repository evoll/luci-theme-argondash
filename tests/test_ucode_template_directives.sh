#!/bin/sh
set -eu

if grep -R -n -E '\{%[[:space:]]*else[[:space:]]*:' ucode/template; then
	echo "Invalid ucode template directive: else must not use a colon" >&2
	exit 1
fi

echo "ucode template else directives are valid"

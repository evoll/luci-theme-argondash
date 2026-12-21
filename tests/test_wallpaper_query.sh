#!/bin/sh
set -eu

repo_root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
function_source=$(sed -n '/^fetch_pic_url() {/,/^}/p' \
	"$repo_root/root/usr/libexec/rpcd/luci.argondash_wallpaper")
[ -n "$function_source" ] || { echo "fetch_pic_url function not found" >&2; exit 1; }
eval "$function_source"

capture=$(mktemp)
trap 'rm -f "$capture"' EXIT HUP INT TERM
export capture

wget() {
	printf '%s\n' "$*" >> "$capture"
	printf '{}'
}

jsonfilter() {
	cat >/dev/null
	printf 'https://images.example.test/photo.jpg\n'
}

expect_query() {
	case "$2" in
		*"$1"*) ;;
		*) echo "missing query fragment '$1' in: $2" >&2; exit 1 ;;
	esac
}

: > "$capture"
WEB_PIC_SRC=wallhaven API_KEY= EXACT_RESO=1 fetch_pic_url >/dev/null
query=$(cat "$capture")
expect_query 'resolutions=1920x1080' "$query"
expect_query 'sorting=random' "$query"

: > "$capture"
WEB_PIC_SRC=wallhaven API_KEY=demo-key EXACT_RESO=0 fetch_pic_url >/dev/null
query=$(cat "$capture")
expect_query 'apikey=demo-key' "$query"
expect_query 'atleast=1920x1080' "$query"

: > "$capture"
WEB_PIC_SRC=wallhaven_42 API_KEY=demo-key EXACT_RESO=1 fetch_pic_url >/dev/null
query=$(cat "$capture")
expect_query 'apikey=demo-key' "$query"
expect_query 'q=id%3A42' "$query"
expect_query 'resolutions=1920x1080' "$query"

: > "$capture"
WEB_PIC_SRC=wallhaven_42 API_KEY= EXACT_RESO=0 fetch_pic_url >/dev/null
query=$(cat "$capture")
expect_query 'q=id%3A42' "$query"
expect_query 'atleast=1920x1080' "$query"

echo 'Wallhaven query builder: 4 cases passed'

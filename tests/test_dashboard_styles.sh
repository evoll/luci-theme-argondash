#!/bin/sh
set -eu

repo_dir=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
less_dir="$repo_dir/less"
css_dir="$repo_dir/htdocs/luci-static/argondash/css"

for path in \
	"$less_dir/layout.less" \
	"$css_dir/cascade.css"; do
	grep -Fq 'border-top: 1px solid var(--dashboard-border)' "$path" || {
		echo "dashboard divider does not use a theme-aware border in $path" >&2
		exit 1
	}
	grep -Fq 'dashboard-icon:not(.dashboard-kpi-icon)' "$path" || {
		echo "dashboard icon mask rule is missing in $path" >&2
		exit 1
	}
done

for path in \
	"$less_dir/cascade.less" \
	"$css_dir/cascade.css"; do
	grep -A 8 -F '#iwsvg,' "$path" | grep -Fq 'box-sizing: border-box' || {
		echo "wireless SVG graphs do not use border-box sizing in $path" >&2
		exit 1
	}
	if grep -A 8 -F '#iwsvg {' "$path" | grep -Fq 'border-top: 0'; then
		echo "iwsvg top border is still disabled in $path" >&2
		exit 1
	fi
done

grep -Fq -- '--chart-frame-color: #3a3a50' "$less_dir/dark.less"
grep -Fq -- '--chart-frame-color: #3a3a50' "$css_dir/dark.css"
grep -Fq -- '--chart-background: #1a1a2e' "$less_dir/dark.less"
grep -Fq -- '--chart-background: #1a1a2e' "$css_dir/dark.css"
grep -Fq 'body .main-right > #maincontent .Dashboard' "$less_dir/dark.less"
grep -Fq 'body .main-right > #maincontent .Dashboard' "$css_dir/dark.css"

echo "dashboard and wireless chart theme rules are present"

for path in \
	"$less_dir/page-fix.less" \
	"$css_dir/cascade.css"; do
	grep -Fq '[data-page="admin-status-channel_analysis"] [data-tab-title]:not([data-tab-active="true"])' "$path" || {
		echo "inactive channel-analysis tabs are not kept measurable in $path" >&2
		exit 1
	}
	grep -Fq 'display: block !important' "$path" || {
		echo "hidden channel-analysis tabs remain display:none in $path" >&2
		exit 1
	}
done

for path in \
	"$less_dir/cascade.less" \
	"$css_dir/cascade.css"; do
	grep -Fq 'white-space: normal !important' "$path" || {
		echo "sidebar submenu labels do not wrap in $path" >&2
		exit 1
	}
	grep -Fq -- '-webkit-line-clamp: 2' "$path" || {
		echo "sidebar submenu labels are not limited to two lines in $path" >&2
		exit 1
	}
done

echo "channel analysis tabs and sidebar label rules are present"

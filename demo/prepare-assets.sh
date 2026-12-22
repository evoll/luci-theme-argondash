#!/usr/bin/env bash
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
demo_dir="$repo_root/demo"
work_dir="$(mktemp -d)"
trap 'rm -rf "$work_dir"' EXIT
curl_args=(--fail --silent --show-error --location)
if [[ "${CURL_INSECURE:-0}" == "1" ]]; then
	curl_args+=(--insecure)
fi

get_latest_release() {
	local repository="$1"
	curl "${curl_args[@]}" "https://api.github.com/repos/evoll/${repository}/releases/latest"
}

asset_url() {
	local json_file="$1" package_prefix="$2"
	python3 - "$json_file" "$package_prefix" <<'PY'
import json, sys
release = json.load(open(sys.argv[1], encoding="utf-8"))
prefix = sys.argv[2]
matches = [a for a in release.get("assets", [])
           if a.get("name", "").startswith(prefix)
           and "24.10.x" in a.get("name", "")
           and a.get("name", "").endswith(".ipk")]
if len(matches) != 1:
    raise SystemExit(f"Expected one 24.10 IPK for {prefix}; found {len(matches)}")
print(matches[0]["browser_download_url"])
PY
}

language_asset_name() {
	local json_file="$1" package_prefix="$2"
	python3 - "$json_file" "$package_prefix" <<'PY'
import json, sys
release = json.load(open(sys.argv[1], encoding="utf-8"))
prefix = sys.argv[2]
platforms = {"23.05": ("23.05.x", ".ipk"),
             "24.10": ("24.10.x", ".ipk"),
             "25.12": ("25.12.x", ".apk")}
result = {}
for version, (target, extension) in platforms.items():
    matches = [a["name"] for a in release.get("assets", [])
               if a.get("name", "").startswith(prefix)
               and target in a.get("name", "")
               and a.get("name", "").endswith(extension)]
    if len(matches) != 1:
        raise SystemExit(f"Expected one {version} language package for {prefix}; found {len(matches)}")
    result[version] = matches[0]
print(json.dumps(result))
PY
}

extract_ipk() {
	local url="$1" destination="$2" package_file="$work_dir/package.ipk"
	mkdir -p "$destination"
	curl "${curl_args[@]}" "$url" -o "$package_file"
	# OpenWrt 24.10 IPKs are gzip-compressed tar containers with data.tar.gz inside.
	tar -xOzf "$package_file" ./data.tar.gz | tar -xzf - -C "$destination"
}

mkdir -p "$work_dir/releases"
get_latest_release luci-theme-argondash > "$work_dir/releases/theme.json"
get_latest_release luci-app-argondash-config > "$work_dir/releases/config.json"

theme_tag="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["tag_name"])' "$work_dir/releases/theme.json")"
config_tag="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["tag_name"])' "$work_dir/releases/config.json")"
theme_pkg="$(asset_url "$work_dir/releases/theme.json" 'luci-theme-argondash_')"
theme_ru="$(asset_url "$work_dir/releases/theme.json" 'luci-i18n-argondash-ru_')"
config_pkg="$(asset_url "$work_dir/releases/config.json" 'luci-app-argondash-config_')"
config_ru="$(asset_url "$work_dir/releases/config.json" 'luci-i18n-argondash-config-ru_')"
theme_ru_versions="$(language_asset_name "$work_dir/releases/theme.json" 'luci-i18n-argondash-ru')"
config_ru_versions="$(language_asset_name "$work_dir/releases/config.json" 'luci-i18n-argondash-config-ru')"

rm -rf "$demo_dir/vendor"
mkdir -p "$demo_dir/vendor/theme" "$demo_dir/vendor/config" "$demo_dir/vendor/theme-ru" "$demo_dir/vendor/config-ru"
extract_ipk "$theme_pkg" "$demo_dir/vendor/theme"
extract_ipk "$theme_ru" "$demo_dir/vendor/theme-ru"
extract_ipk "$config_pkg" "$demo_dir/vendor/config"
extract_ipk "$config_ru" "$demo_dir/vendor/config-ru"

python3 - "$demo_dir/build-info.json" "$theme_tag" "$config_tag" "$theme_pkg" "$theme_ru" "$config_pkg" "$config_ru" "$theme_ru_versions" "$config_ru_versions" <<'PY'
import json, pathlib, sys
path, theme, config, theme_pkg, theme_ru, config_pkg, config_ru, theme_ru_versions, config_ru_versions = sys.argv[1:]
data = {
    "theme": {"tag": theme, "asset": pathlib.PurePosixPath(theme_pkg).name},
    "configurator": {"tag": config, "asset": pathlib.PurePosixPath(config_pkg).name},
    "language": {
        "en": "built-in",
        "ru": {"theme": pathlib.PurePosixPath(theme_ru).name,
               "configurator": pathlib.PurePosixPath(config_ru).name,
               "versions": {
                   version: {"theme": theme_name, "configurator": json.loads(config_ru_versions)[version]}
                   for version, theme_name in json.loads(theme_ru_versions).items()
               }}
    },
    "source": "latest 24.10 packages from each repository release"
}
pathlib.Path(path).write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
PY

printf 'Prepared demo from %s and %s\n' "$theme_tag" "$config_tag"

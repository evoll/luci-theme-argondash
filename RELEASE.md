# Changelog — luci-theme-argondash

## v1.0.5 — 2026-12-22

- Restore semantic button colors across LuCI network pages: disconnect/stop actions are red, restart actions use the intended neutral treatment, and reboot actions are red in both themes.
- Improve dark-mode loading text contrast and keep the apply-changes banner turquoise with white text in both themes.
- Restore visible port status colors in dark mode: LAN links are green and WAN is red, matching light mode.
- Improve network overview cards and labels, wireless radio panels, tooltip borders, port-state highlights, and dark/light contrast.
- Correct configurator field alignment and time-setting controls; remove Snapshot from supported release targets.

## v1.0.4 — 2026-12-21

- Fix stable SDK cache handling so release jobs package the current repository commit instead of stale cached source.

## v1.0.3 — 2026-12-21

- Install the rpcd wallpaper service as an executable so rpcd can register `luci.argondash_wallpaper`.
- Ship the theme version as a package asset and keep it synchronized with `PKG_VERSION`, including package upgrades.
- Correct Ucode template `else` syntax and use the source `PKG_RELEASE` in OpenWrt 23.05 asset names.
- Add runtime-oriented shell checks for rpcd script permissions and package version synchronization.

## v1.0.2 — 2026-12-21

- Add the `ucode-mod-math` dependency required by the login template.
- Add visual checks for login and configuration layouts in light/dark mode at desktop/mobile sizes.
- Validate wallpaper query construction and avoid malformed Wallhaven requests.

## v1.0.1 — 2026-04-27

Fork of [luci-theme-argon](https://github.com/jerrykuku/luci-theme-argon) by jerrykuku, redesigned in the visual language of [Argon Dashboard 2](https://www.creative-tim.com/product/argon-dashboard).

### Compatibility

Current release builds target OpenWrt **23.05**, **24.10**, and **25.12**. Packages are `.ipk` for 23.05/24.10 and `.apk` for 25.12. Snapshot packages are not published.

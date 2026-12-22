# ArgonDash browser demo

The demo is a static browser preview built around LuCI's real page structure and the ArgonDash theme styles. It reproduces the login screen, navigation tree, overview, interface and wireless pages, status tables, and the theme configurator with local sample values. It does not boot OpenWrt, connect to a router, validate a password, or change router configuration.

On the login page, select OpenWrt 23.05, 24.10, or 25.12 and English or Russian. The version choice changes the displayed firmware profile and package format. English is built into both projects and has no separate v1.0.5 translation package; the Russian option identifies the matching theme and configurator packages for the selected OpenWrt release. OpenWrt navigation and page components use the same structure and CSS classes as LuCI, rather than a separate dashboard mockup.

The Pages workflow extracts the newest 24.10 packages from the latest releases of `evoll/luci-theme-argondash` and `evoll/luci-app-argondash-config`. OpenWrt 24.10 packages use the IPK archive format, which the workflow can unpack without installing package tools. The theme CSS and configurator source are taken from the package payloads; the static demo renders their key settings as browser-only controls. It also reads the release assets for 23.05, 24.10, and 25.12 so the displayed Russian package filenames match the selected profile.

The workflow runs on changes to this directory, when a theme release is published, on manual dispatch, and every six hours. The schedule also refreshes configurator assets because its releases are published from a separate repository. The loaded release tags and language package asset names are shown in the demo.

To prepare the assets locally, run:

```sh
bash demo/prepare-assets.sh
```

Then serve the repository's `demo/` directory with any static HTTP server. The `vendor/` folder and `build-info.json` are generated and are not committed.

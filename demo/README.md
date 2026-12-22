# ArgonDash browser demo

The current browser preview is a static page, not a running OpenWrt virtual machine. It uses the ArgonDash package styles and LuCI page structure, but its status values are fictional, documented-range examples. It has no connection to a router and does not apply settings.

The login page offers OpenWrt 23.05, 24.10, and 25.12 plus English and Russian. The version selector changes the displayed profile and package format. English is built into both projects; the Russian package names are shown for the selected release.

The Pages workflow extracts the newest 24.10 theme and configurator packages from their release repositories, then refreshes the preview when new releases are published and on a six-hour schedule. Release tags and Russian package filenames are visible in the demo.

To prepare package assets locally, run:

```sh
bash demo/prepare-assets.sh
```

Serve the `demo/` directory with a static HTTP server. `vendor/` and `build-info.json` are generated and are not committed.

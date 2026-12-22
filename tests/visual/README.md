# ArgonDash visual checks

The browser fixture loads the checked-in CSS and captures login, configuration, dashboard/Wi-Fi, network overview, and port-state examples in light/dark mode at desktop/mobile sizes. Coverage includes chart frames, channel tabs, dark-mode contrast, tooltip borders and semantic action colors, plus the LAN/WAN port status stripes. It does not emulate rpcd, UCI, ucode templates, or the full LuCI application.

## Run

Requirements: Python 3, Playwright for Python, and Chromium. Install Playwright with `python3 -m pip install playwright`; install Chromium with `python3 -m playwright install chromium`, or set `CHROMIUM=/path/to/chromium`.

From the theme repository:

```sh
python3 tests/visual/capture.py
```

By default, the runner writes PNGs to `/tmp/argondash-visual`. Choose another destination with `--out`. It fails on JavaScript page errors, missing preview elements, and horizontal overflow. Review the screenshots after CSS changes.

## OpenWrt runtime check

Before release, check the installed theme and configurator on OpenWrt 23.05, 24.10, and 25.12. Review both themes, login, configuration forms, upload list, network overview, port state, and a narrow viewport. The fixture cannot catch missing runtime modules, LuCI template compilation errors, RPC failures, or CSS from installed plugins.

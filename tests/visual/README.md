# ArgonDash visual checks

This browser fixture loads the checked-in `cascade.css` and `dark.css` files and captures the login screen, configuration page, and a Dashboard/Wi-Fi chart fixture in light/dark mode at desktop/mobile sizes. It checks dashboard icon masks and dividers, keeps the two wireless SVG graph frames aligned, and exercises the Channel Analysis tabs in both initial radio orders. A focused dark-mode fixture checks chart canvases, monitoring SVG, network status cards, textarea contrast, and semantic colors for restart, enable, stop, and terminate actions. The channel fixture verifies that hidden-tab SVG labels retain their horizontal spread after either radio tab is activated, and that the Russian “Администрирование” sidebar entry stays on one line. It does not emulate rpcd, UCI, ucode templates, or the full LuCI application.

## Run

Requirements: Python 3, Playwright for Python, and Chromium. Install Playwright with `python3 -m pip install playwright` when it is not already available. Install a browser with `python3 -m playwright install chromium`, or set `CHROMIUM=/path/to/chromium`.

From the theme repository:

```sh
python3 tests/visual/capture.py
```

The runner writes 21 PNGs to `/tmp/argondash-visual` by default. Choose another destination with `--out`. It also fails on JavaScript page errors, missing preview elements, and horizontal overflow. Review the screenshots after changing CSS.

## OpenWrt runtime check

Before a release, repeat the same pages on an OpenWrt device with the built theme and configurator packages installed. Check the actual light/dark mode, login page, configuration form, upload list, and a narrow viewport. The fixture cannot catch missing runtime modules, LuCI template compilation errors, RPC failures, or device-specific CSS from installed plugins.

#!/usr/bin/env python3
"""Capture light/dark ArgonDash previews using the real checked-in CSS."""

import argparse
import os
import socket
import subprocess
import sys
import threading
from pathlib import Path

from playwright.sync_api import sync_playwright


ROOT = Path(__file__).resolve().parents[2]
FIXTURE = "/tests/visual/index.html"


def free_port():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, default=Path("/tmp/argondash-visual"),
                        help="directory for PNG screenshots (default: /tmp/argondash-visual)")
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)

    port = free_port()
    server = subprocess.Popen(
        [sys.executable, "-m", "http.server", str(port), "--bind", "127.0.0.1",
         "--directory", str(ROOT)],
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )
    errors = []
    visual_failures = []
    try:
        # Wait until the local static server accepts connections.
        for _ in range(50):
            try:
                with socket.create_connection(("127.0.0.1", port), timeout=.2):
                    break
            except OSError:
                threading.Event().wait(.1)
        else:
            raise RuntimeError("local preview server did not start")

        with sync_playwright() as playwright:
            try:
                browser = playwright.chromium.launch(
                    args=["--no-sandbox"],
                    **({"executable_path": os.environ["CHROMIUM"]} if os.environ.get("CHROMIUM") else {}),
                )
            except Exception as error:
                raise RuntimeError(
                    "Chromium could not start. Install it with `python3 -m playwright install chromium` "
                    "or set CHROMIUM to a working browser binary."
                ) from error
            try:
                for view in ("config", "login", "dashboard"):
                    for mode in ("light", "dark"):
                        for label, width, height in (("desktop", 1440, 1000), ("mobile", 390, 844)):
                            page = browser.new_page(viewport={"width": width, "height": height},
                                                    device_scale_factor=1)
                            page.on("pageerror", lambda error: errors.append(str(error)))
                            page.goto(f"http://127.0.0.1:{port}{FIXTURE}?view={view}&mode={mode}",
                                      wait_until="networkidle")
                            if mode == "dark":
                                page.locator("#argondash-dark-css").wait_for(state="attached")
                            selector = {
                                "login": ".login-form",
                                "dashboard": ".visual-dashboard",
                                "config": ".visual-config",
                            }[view]
                            page.locator(selector).wait_for(state="visible")
                            dimensions = page.evaluate("""() => ({
                                viewport: document.documentElement.clientWidth,
                                content: document.documentElement.scrollWidth,
                                panel: getComputedStyle(document.querySelector('.login-form')).backgroundColor,
                                footer: getComputedStyle(document.querySelector('.login-form footer a')).color,
                                mode: document.body.dataset.mode
                            })""")
                            if dimensions["content"] > dimensions["viewport"]:
                                visual_failures.append(
                                    f"horizontal overflow on {view}/{mode}/{label}: {dimensions}"
                                )
                            if view == "login" and dimensions["panel"] in ("transparent", "rgba(0, 0, 0, 0)"):
                                visual_failures.append(
                                    f"login panel has no visible background on {mode}: {dimensions}"
                                )
                            expected_footer = "rgb(238, 242, 255)" if mode == "dark" else "rgb(16, 36, 74)"
                            if dimensions["footer"] != expected_footer:
                                visual_failures.append(
                                    f"unexpected {mode} login footer color on {label}: {dimensions}"
                                )
                            if view == "dashboard":
                                dashboard = page.evaluate("""() => {
                                    const icon = document.querySelector('#dashboard-icon');
                                    const divider = document.querySelector('#dashboard-divider');
                                    const first = document.querySelector('#iwsvg');
                                    const second = document.querySelector('#iwsvg2');
                                    const iconStyle = getComputedStyle(icon);
                                    const dividerStyle = getComputedStyle(divider);
                                    const firstStyle = getComputedStyle(first);
                                    const secondStyle = getComputedStyle(second);
                                    return {
                                        maskImage: iconStyle.maskImage,
                                        webkitMaskImage: iconStyle.webkitMaskImage,
                                        iconSource: iconStyle.getPropertyValue('--dashboard-icon'),
                                        iconWidth: icon.getBoundingClientRect().width,
                                        dividerColor: dividerStyle.borderTopColor,
                                        dividerWidth: divider.getBoundingClientRect().width,
                                        firstBox: firstStyle.boxSizing,
                                        secondBox: secondStyle.boxSizing,
                                        firstTop: first.getBoundingClientRect().top,
                                        firstBottom: first.getBoundingClientRect().bottom,
                                        secondTop: second.getBoundingClientRect().top,
                                        firstBorderTop: firstStyle.borderTopWidth,
                                        firstBorderBottom: firstStyle.borderBottomWidth,
                                        signalColor: getComputedStyle(document.querySelector("#signal-label")).color,
                                        signalShadow: getComputedStyle(document.querySelector("#signal-label")).textShadow
                                    };
                                }""")
                                masks = (dashboard["maskImage"], dashboard["webkitMaskImage"])
                                if all(not value or value == "none" for value in masks) or dashboard["iconWidth"] <= 0:
                                    visual_failures.append(f"Dashboard icon is not painted on {mode}/{label}: {dashboard}")
                                if dashboard["dividerWidth"] <= 0 or dashboard["dividerColor"] == "rgb(0, 0, 0)":
                                    visual_failures.append(f"Dashboard divider is not visible on {mode}/{label}: {dashboard}")
                                if dashboard["firstBox"] != "border-box" or dashboard["secondBox"] != "border-box":
                                    visual_failures.append(f"wireless SVG charts do not use aligned border boxes on {mode}/{label}: {dashboard}")
                                if dashboard["firstBorderTop"] != dashboard["firstBorderBottom"]:
                                    visual_failures.append(f"wireless SVG chart borders are asymmetric on {mode}/{label}: {dashboard}")

                                expected_signal_color = "rgb(52, 66, 88)" if mode == "light" else "rgb(200, 211, 224)"
                                if dashboard["signalColor"] != expected_signal_color or dashboard["signalShadow"] != "none":
                                    visual_failures.append(f"Dashboard signal labels lack theme-appropriate contrast on {mode}/{label}: {dashboard}")
                                if dashboard["secondTop"] < dashboard["firstBottom"]:
                                    visual_failures.append(f"wireless SVG chart panels overlap on {mode}/{label}: {dashboard}")
                            filename = f"{view}-{mode}-{label}.png"
                            page.screenshot(path=str(args.out / filename), full_page=True)
                            print(f"checked {view}/{mode}/{label}; saved {args.out / filename}")
                            page.close()
                for first in ("2g", "5g"):
                    for mode in ("light", "dark"):
                        page = browser.new_page(viewport={"width": 1440, "height": 900}, device_scale_factor=1)
                        page.on("pageerror", lambda error: errors.append(str(error)))
                        page.goto(
                            f"http://127.0.0.1:{port}/tests/visual/channel-analysis.html?first={first}&mode={mode}",
                            wait_until="networkidle",
                        )
                        if mode == "dark":
                            page.locator("#dark-theme").wait_for(state="attached")

                        def check_channel_layout(stage):
                            result = page.evaluate("""() => {
                                const graphs = [...document.querySelectorAll('.channel-graph')].map(graph => {
                                    const labels = [...graph.querySelectorAll('svg text')].map(node => Number(node.getAttribute('x')));
                                    return {
                                        id: graph.id,
                                        width: graph.offsetWidth,
                                        labels: labels,
                                        spread: labels.length ? Math.max(...labels) - Math.min(...labels) : 0,
                                    };
                                });
                                const link = document.querySelector('#administration');
                                const linkStyle = getComputedStyle(link);
                                return {
                                    graphs,
                                    nav: {
                                        width: link.clientWidth,
                                        scrollWidth: link.scrollWidth,
                                        whiteSpace: linkStyle.whiteSpace,
                                        wordBreak: linkStyle.wordBreak,
                                        lineClamp: linkStyle.webkitLineClamp,
                                    },
                                };
                            }""")
                            for graph in result["graphs"]:
                                if graph["width"] < 500 or graph["spread"] < graph["width"] * .5:
                                    visual_failures.append(
                                        f"channel graph collapsed on {first}/{mode}/{stage}: {result}"
                                    )
                            if result["nav"]["whiteSpace"] != "normal" or result["nav"]["lineClamp"] != "2" or result["nav"]["scrollWidth"] > result["nav"]["width"]:
                                visual_failures.append(
                                    f"sidebar administration label does not wrap to two lines on {mode}: {result['nav']}"
                                )

                        check_channel_layout("initial")
                        page.screenshot(path=str(args.out / f"channel-analysis-{first}-{mode}-initial.png"), full_page=True)
                        page.locator("#select-" + ("5g" if first == "2g" else "2g")).click()
                        check_channel_layout("after-tab-switch")
                        page.screenshot(path=str(args.out / f"channel-analysis-{first}-{mode}-switched.png"), full_page=True)
                        print(f"checked channel-analysis/{first}/{mode}; verified both radio tabs")
                        page.close()

                page = browser.new_page(viewport={"width": 1440, "height": 1000}, device_scale_factor=1)
                page.on("pageerror", lambda error: errors.append(str(error)))
                page.goto(f"http://127.0.0.1:{port}/tests/visual/dark-controls.html", wait_until="networkidle")
                page.locator("#dark-theme").wait_for(state="attached")
                dark_audit = page.evaluate("""() => {
                    const get = (selector, property) => getComputedStyle(document.querySelector(selector)).getPropertyValue(property).trim();
                    return {
                        chart: get("#channel_graph", "background-color"),
                        monitor: get("svg#loadavg", "background-color"),
                        iface: get(".ifacebox", "background-color"),
                        textarea: get("textarea", "background-color"),
                        textareaText: get("textarea", "color"),
                        terminate: get(".cbi-button-negative", "background-color"),
                        restart: get(".cbi-button-action", "background-color"),
                        enable: get(".cbi-button-positive", "background-color"),
                        stop: get(".cbi-button-warning", "background-color"),
                        packagePlaceholder: get("#package-filter", "color"),
                        startupStart: get('[data-page="admin-system-startup"] button:nth-of-type(2)', "background-color"),
                        startupRestart: get('[data-page="admin-system-startup"] button:nth-of-type(3)', "background-color"),
                        startupReload: get('[data-page="admin-system-startup"] button:nth-of-type(4)', "background-color"),
                        startupStop: get('[data-page="admin-system-startup"] button:nth-of-type(5)', "background-color"),
                        graphText: get("#channel_graph svg text", "fill")
                    };
                }""")
                expected_dark = {
                    "chart": "rgb(21, 21, 37)",
                    "monitor": "rgb(21, 21, 37)",
                    "iface": "rgb(32, 32, 52)",
                    "textarea": "rgb(21, 21, 37)",
                    "textareaText": "rgb(211, 219, 234)",
                    "terminate": "rgb(217, 54, 85)",
                    "restart": "rgb(94, 114, 228)",
                    "enable": "rgb(22, 135, 90)",
                    "stop": "rgb(201, 79, 49)",
                    "startupStart": "rgb(22, 135, 90)",
                    "startupRestart": "rgb(94, 114, 228)",
                    "startupReload": "rgb(17, 166, 196)",
                    "startupStop": "rgb(201, 79, 49)",
                    "packagePlaceholder": "rgb(168, 178, 196)",
                    "graphText": "rgb(200, 211, 224)",
                }
                for name, expected in expected_dark.items():
                    if dark_audit[name] != expected:
                        visual_failures.append(f"dark {name} has unexpected computed style: {dark_audit}")
                page.screenshot(path=str(args.out / "dark-controls-surfaces-buttons.png"), full_page=True)
                print(f"checked dark controls, chart surfaces, and text contrast: {dark_audit}")
                page.close()
            finally:
                browser.close()
        if errors:
            visual_failures.append("browser page errors: " + "; ".join(errors))
        if visual_failures:
            raise RuntimeError("; ".join(visual_failures))
    finally:
        server.terminate()
        server.wait(timeout=5)


if __name__ == "__main__":
    try:
        main()
    except RuntimeError as error:
        print(f"visual check failed: {error}", file=sys.stderr)
        raise SystemExit(1)

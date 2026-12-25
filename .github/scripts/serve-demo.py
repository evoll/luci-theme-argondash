#!/usr/bin/env python3
"""Serve the demo at the same path prefix used by GitHub Pages."""
import functools
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[2] / "web"
PREFIX = "/luci-theme-argondash/"


class Handler(SimpleHTTPRequestHandler):
    def translate_path(self, path):
        parts = urlsplit(path)
        if not parts.path.startswith(PREFIX):
            return str(ROOT / "__outside_demo__")
        return super().translate_path("/" + parts.path[len(PREFIX):])


if __name__ == "__main__":
    server = ThreadingHTTPServer(("127.0.0.1", 4173), functools.partial(Handler, directory=str(ROOT)))
    server.serve_forever()

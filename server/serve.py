"""Serves the Geared product site from site/ on http://127.0.0.1:8389.

Also answers:
  /icon.png               media/icon.png
  /geared.schema.json     schemas/geared.schema.json
  /download/geared.vsix   the newest geared-*.vsix in the repository root

Run:  pythonw serve.py            (127.0.0.1:8389)
      python serve.py --host 0.0.0.0 --port 8389   (reachable on the LAN)
"""

from __future__ import annotations

import argparse
import logging
import mimetypes
import re
import sys
import time
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parent.parent
SITE = ROOT / "site"
FIXED = {
    "/icon.png": ROOT / "media" / "icon.png",
    "/geared.schema.json": ROOT / "schemas" / "geared.schema.json",
}
VSIX_RE = re.compile(r"^geared-(\d+)\.(\d+)\.(\d+)\.vsix$")
TYPES = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".vsix": "application/octet-stream",
}

log = logging.getLogger("geared-site")

try:  # the shared theme picker; the page is served as written if it is missing
    sys.path.append(r"C:\app\trade-ideas\Services")
    import dash_theme  # type: ignore
except Exception:  # noqa: BLE001
    dash_theme = None


def newest_vsix() -> Path | None:
    found = []
    for p in ROOT.glob("geared-*.vsix"):
        m = VSIX_RE.match(p.name)
        if m:
            found.append((tuple(int(x) for x in m.groups()), p))
    return max(found)[1] if found else None


def resolve(path: str) -> Path | None:
    if path in FIXED:
        return FIXED[path]
    if path == "/download/geared.vsix":
        return newest_vsix()
    rel = "index.html" if path in ("/", "") else path.lstrip("/")
    target = (SITE / rel).resolve()
    if target.is_dir():
        target = target / "index.html"
    try:
        target.relative_to(SITE)
    except ValueError:
        return None
    return target if target.is_file() else None


class Handler(BaseHTTPRequestHandler):
    server_version = "GearedSite/1.0"
    sys_version = ""

    def do_GET(self) -> None:  # noqa: N802
        self.reply(head=False)

    def do_HEAD(self) -> None:  # noqa: N802
        self.reply(head=True)

    def reply(self, head: bool) -> None:
        path = unquote(urlsplit(self.path).path)
        target = resolve(path)
        if target is None:
            self.send_error(HTTPStatus.NOT_FOUND, "Not found")
            return
        try:
            body = target.read_bytes()
        except OSError:
            self.send_error(HTTPStatus.NOT_FOUND, "Not found")
            return
        ctype = TYPES.get(target.suffix.lower()) or mimetypes.guess_type(target.name)[0] or "application/octet-stream"
        if ctype.startswith("text/html") and dash_theme is not None:
            try:
                body = dash_theme.page(body)
            except Exception:  # noqa: BLE001
                log.exception("theme injection failed; sending the page as written")
        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-cache")
        self.send_header("X-Content-Type-Options", "nosniff")
        if target.suffix.lower() == ".vsix":
            self.send_header("Content-Disposition", f'attachment; filename="{target.name}"')
        self.end_headers()
        if not head:
            self.wfile.write(body)

    def log_message(self, fmt: str, *args) -> None:
        log.info("%s %s", self.address_string(), fmt % args)


def already_running(port: int) -> bool:
    """True when this site already answers on the port (a second start, e.g. by hand after sign-in)."""
    import urllib.request

    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/favicon.svg", timeout=3) as r:
            return r.headers.get("Server", "").startswith(Handler.server_version)
    except Exception:  # noqa: BLE001
        return False


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=8389)
    args = ap.parse_args()
    logging.basicConfig(
        filename=str(Path(__file__).with_name("serve.log")),
        level=logging.INFO,
        format="%(asctime)s %(levelname)s %(message)s",
    )
    # At sign-in the network may not be up yet, so a failed bind retries soon, then backs off.
    delay = 15
    while True:
        try:
            httpd = ThreadingHTTPServer((args.host, args.port), Handler)
            break
        except OSError as e:
            if already_running(args.port):
                log.info("another copy already serves port %s; exiting", args.port)
                return 0
            log.warning("cannot listen on %s:%s (%s); retrying in %ss", args.host, args.port, e, delay)
            time.sleep(delay)
            delay = min(delay * 2, 300)
    httpd.daemon_threads = True
    log.info("serving %s on http://%s:%s", SITE, args.host, args.port)
    try:
        httpd.serve_forever()
    finally:
        httpd.server_close()
    return 0


if __name__ == "__main__":
    sys.exit(main())

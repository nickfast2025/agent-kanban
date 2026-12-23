"""Serve only the self-contained demo on a loopback port, with no local API."""
import argparse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import time

PAGE = Path(__file__).resolve().parents[1] / "demo.html"


class Demo(BaseHTTPRequestHandler):
    # Chromium can preconnect without sending a request. Bound the lifetime of
    # that individual connection independently of the preview's idle timeout.
    timeout = 10

    def do_HEAD(self):
        self.send_page(body=False)

    def do_GET(self):
        self.send_page(body=True)

    def send_page(self, *, body):
        if self.path.partition("?")[0] != "/":
            self.send_error(404)
            return
        try:
            page = PAGE.read_bytes()
        except OSError:
            self.send_error(503)
            return
        self.server.last = time.monotonic()
        try:
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(page)))
            self.end_headers()
            if body:
                self.wfile.write(page)
        except (ConnectionError, TimeoutError):
            # A tab was closed, refreshed or stopped before the response finished.
            return

    def log_message(self, *args):
        pass


class PreviewServer(ThreadingHTTPServer):
    request_queue_size = 32

    def __init__(self, port=0):
        super().__init__(("127.0.0.1", port), Demo)
        self.timeout = 2
        self.last = time.monotonic()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=0)
    with PreviewServer(parser.parse_args().port) as server:
        print(json.dumps({"url": f"http://127.0.0.1:{server.server_port}/"}), flush=True)
        while time.monotonic() - server.last < 3600:
            server.handle_request()

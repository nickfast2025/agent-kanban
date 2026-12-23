"""Regression checks for opening the shareable page in embedded browsers."""
import http.client
import socket
import sys
from contextlib import closing
from pathlib import Path
from threading import Thread
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "examples"))
from preview import PAGE as PAGE_PATH, PreviewServer

PAGE = PAGE_PATH.read_bytes()


class PreviewTests(unittest.TestCase):
    def setUp(self):
        self.server = PreviewServer()
        self.address = self.server.server_address
        worker = Thread(target=self.server.serve_forever, args=(0.05,), daemon=True)
        worker.start()
        self.addCleanup(self.server.server_close)
        self.addCleanup(worker.join, 2)
        self.addCleanup(self.server.shutdown)

    def request(self, method, route):
        with closing(http.client.HTTPConnection(*self.address, timeout=2)) as conn:
            conn.request(method, route)
            response = conn.getresponse()
            return response.status, response.getheader("Content-Length"), response.read()

    def test_browser_preconnect_does_not_block_another_tab(self):
        with socket.create_connection(self.address, timeout=2):
            self.assertEqual(self.request("GET", "/"), (200, str(len(PAGE)), PAGE))

    def test_query_and_head(self):
        self.assertEqual(self.request("HEAD", "/"), (200, str(len(PAGE)), b""))
        self.assertEqual(self.request("GET", "/?view=demo"), (200, str(len(PAGE)), PAGE))
        self.assertEqual(self.request("GET", "/favicon.ico")[0], 404)

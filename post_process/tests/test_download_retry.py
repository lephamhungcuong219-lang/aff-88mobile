"""download_media.download: tries again after a transient failure, gives up at once on a 4xx."""

import http.server
import socket
import tempfile
import threading
import unittest
from pathlib import Path

from post_process import download_media
from post_process.errors import E_DOWNLOAD


class FlakyHandler(http.server.BaseHTTPRequestHandler):
    # answers per path, popped one by one: an int is an HTTP error code, bytes is the body
    plan: dict[str, list[int | bytes]] = {}
    hits: dict[str, int] = {}

    def do_GET(self) -> None:  # noqa: N802
        self.hits[self.path] = self.hits.get(self.path, 0) + 1
        answers = self.plan[self.path]
        answer = answers.pop(0) if len(answers) > 1 else answers[0]
        if isinstance(answer, int):
            self.send_error(answer)
            return
        self.send_response(200)
        self.send_header("Content-Length", str(len(answer)))
        self.end_headers()
        self.wfile.write(answer)

    def log_message(self, *args: object) -> None:
        pass


class DownloadRetryTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), FlakyHandler)
        cls.base = f"http://127.0.0.1:{cls.server.server_address[1]}"
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.server.shutdown()
        cls.server.server_close()

    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.target = Path(self.tmp.name) / "v.mp4"
        FlakyHandler.plan, FlakyHandler.hits = {}, {}

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def test_retries_server_error_then_succeeds(self) -> None:
        FlakyHandler.plan["/a"] = [503, 502, b"video"]
        download_media.download(f"{self.base}/a", self.target, waits=(0, 0, 0))
        self.assertEqual(self.target.read_bytes(), b"video")
        self.assertEqual(FlakyHandler.hits["/a"], 3)
        self.assertFalse(self.target.with_name("v.mp4.part").exists())

    def test_retries_empty_answer(self) -> None:
        FlakyHandler.plan["/e"] = [b"", b"video"]
        download_media.download(f"{self.base}/e", self.target, waits=(0,))
        self.assertEqual(self.target.read_bytes(), b"video")

    def test_client_error_fails_without_retry(self) -> None:
        FlakyHandler.plan["/gone"] = [403]
        with self.assertRaises(download_media.MediaError) as ctx:
            download_media.download(f"{self.base}/gone", self.target, waits=(0, 0, 0))
        self.assertEqual(ctx.exception.code, E_DOWNLOAD)
        self.assertEqual(FlakyHandler.hits["/gone"], 1)
        self.assertFalse(self.target.exists())

    def test_gives_up_after_all_waits(self) -> None:
        FlakyHandler.plan["/down"] = [503]
        with self.assertRaises(download_media.MediaError):
            download_media.download(f"{self.base}/down", self.target, waits=(0, 0))
        self.assertEqual(FlakyHandler.hits["/down"], 3)

    def test_unreachable_host_is_retried(self) -> None:
        # a closed port: connection refused, like a DNS / network hiccup
        with socket.socket() as s:
            s.bind(("127.0.0.1", 0))
            port = s.getsockname()[1]
        with self.assertRaises(download_media.MediaError) as ctx:
            download_media.download(f"http://127.0.0.1:{port}/x", self.target, waits=(0, 0))
        self.assertTrue(download_media.is_transient(ctx.exception))


if __name__ == "__main__":
    unittest.main()

"""HEVC → H.264: bước tải chỉ chờ mạng (--defer-reencode), bước cắt cảnh (CPU) mã hoá lại.

Chạy: .venv/Scripts/python -m unittest discover -s post_process/tests -t .
Cần ffmpeg có libx265 (bỏ qua nếu không có).
"""

import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

from post_process import download_media
from post_process.encoding import ensure_h264, video_codec
from post_process.errors import E_DOWNLOAD, E_FFMPEG, ScriptError


def make_video(path: Path, codec: str) -> bool:
    result = subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=size=160x120:rate=10", "-t", "1",
         "-c:v", codec, "-pix_fmt", "yuv420p", str(path)],
        capture_output=True, check=False,
    )
    return result.returncode == 0


@unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"), "cần ffmpeg / ffprobe")
class H264Tests(unittest.TestCase):
    def setUp(self) -> None:
        self.dir = Path(tempfile.mkdtemp(prefix="acme-h264-"))
        self.hevc = self.dir / "src_hevc.mp4"
        if not make_video(self.hevc, "libx265"):
            self.skipTest("ffmpeg không có libx265")
        self.h264 = self.dir / "src_h264.mp4"
        make_video(self.h264, "libx264")

    def tearDown(self) -> None:
        shutil.rmtree(self.dir, ignore_errors=True)

    def test_ensure_h264_reencodes_hevc_in_place(self) -> None:
        video = self.dir / "a.mp4"
        shutil.copy(self.hevc, video)
        lines: list[str] = []
        self.assertTrue(ensure_h264(video, lines.append))
        self.assertEqual(video_codec(video), "h264")
        self.assertIn("HEVC", lines[0])
        self.assertFalse((self.dir / "a.encoding.mp4").exists(), "không để lại file tạm")
        self.assertFalse(ensure_h264(video), "đã là H.264 thì không làm gì (chạy tiếp bước lần hai)")

    def test_ensure_h264_keeps_h264(self) -> None:
        before = self.h264.read_bytes()
        self.assertFalse(ensure_h264(self.h264))
        self.assertEqual(self.h264.read_bytes(), before)

    def test_unreadable_video_has_error_code_of_caller(self) -> None:
        bad = self.dir / "bad.mp4"
        bad.write_bytes(b"not a video")
        with self.assertRaises(ScriptError) as split_err:
            ensure_h264(bad)
        self.assertEqual(split_err.exception.code, E_FFMPEG, "ở bước cắt cảnh: lỗi ffmpeg, không phải lỗi tải")
        with self.assertRaises(ScriptError) as download_err:
            video_codec(bad)
        self.assertEqual(download_err.exception.code, E_DOWNLOAD)

    def test_download_defer_keeps_hevc(self) -> None:
        video = self.dir / "out" / "v.mp4"
        video.parent.mkdir()
        download_media.fetch_video(self.hevc.as_uri(), video, reencode=False)
        self.assertEqual(video_codec(video), "hevc", "--defer-reencode: giữ nguyên, để bước CPU mã hoá")
        self.assertFalse((video.parent / "v.download.mp4").exists())

    def test_download_without_defer_reencodes(self) -> None:
        video = self.dir / "out2" / "v.mp4"
        video.parent.mkdir()
        download_media.fetch_video(self.hevc.as_uri(), video)
        self.assertEqual(video_codec(video), "h264")


if __name__ == "__main__":
    unittest.main()

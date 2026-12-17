"""final_report: mỗi video ghi "Giọng đọc: <tên giọng>" (web hiện ở khung Lời thoại & phụ đề)."""

import json
import tempfile
import unittest
from pathlib import Path

from post_process.final_report import build_report


class VoiceLineTest(unittest.TestCase):
    def test_voice_per_video(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            folder, final = Path(tmp) / "7400", Path(tmp) / "final"
            folder.mkdir()
            final.mkdir()
            tts = folder / "tts.json"
            tts.write_text(json.dumps({"videos": [
                {"video_index": 1, "voice": "Charon", "video_duration": 17.5, "segments": [{"text": "Câu một."}]},
                {"video_index": 2, "video_duration": 18.0, "segments": []},
            ]}), encoding="utf-8")
            report = build_report(tts, final)
        one, two = report.split("VIDEO 1")[1].split("VIDEO 2")
        self.assertIn("Giọng đọc: Charon", one)
        self.assertNotIn("Giọng đọc", two, "không biết giọng thì không ghi")


if __name__ == "__main__":
    unittest.main()

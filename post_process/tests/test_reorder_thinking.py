"""gemini_reorder: fixed thinking level (REORDER_THINKING_LEVEL), no temperature (ignored since Gemini 3.6)."""

import os
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from post_process import gemini_reorder as reorder
from post_process.gemini_errors import http_error


def request(level: str | None) -> dict:
    env = {} if level is None else {"REORDER_THINKING_LEVEL": level}
    with tempfile.TemporaryDirectory() as tmp, mock.patch.dict(os.environ, env):
        if level is None:
            os.environ.pop("REORDER_THINKING_LEVEL", None)
        (Path(tmp) / "1.mp4").write_bytes(b"x")
        scenes = [{"scene_number": 1, "duration": 3.0, "start": 0.0, "end": 3.0}]
        return reorder.build_request(scenes, Path(tmp), reorder.video_policy(scenes, None))


class ThinkingLevelTest(unittest.TestCase):
    def test_default_is_medium(self) -> None:
        with mock.patch.dict(os.environ, {}, clear=False):
            os.environ.pop("REORDER_THINKING_LEVEL", None)
            self.assertEqual(reorder.thinking_level(), "medium")

    def test_override_and_model_default(self) -> None:
        with mock.patch.dict(os.environ, {"REORDER_THINKING_LEVEL": "Medium"}):
            self.assertEqual(reorder.thinking_level(), "medium")
        with mock.patch.dict(os.environ, {"REORDER_THINKING_LEVEL": ""}):
            self.assertIsNone(reorder.thinking_level())

    def test_invalid_level_stops(self) -> None:
        with mock.patch.dict(os.environ, {"REORDER_THINKING_LEVEL": "max"}), self.assertRaises(SystemExit):
            reorder.thinking_level()

    def test_request_body(self) -> None:
        config = request(None)["generationConfig"]
        self.assertEqual(config["thinkingConfig"], {"thinkingLevel": "medium"})
        self.assertNotIn("temperature", config)
        self.assertNotIn("thinkingConfig", request("")["generationConfig"])

    def test_refused_thinking_level_retries_without_it(self) -> None:
        sent: list[dict] = []

        def fake(body: dict, model: str, key: str) -> dict:
            sent.append(dict(body["generationConfig"]))
            if "thinkingConfig" in body["generationConfig"]:
                raise http_error(400, '{"error": {"message": "thinking_level is not supported"}}', "Gemini")
            return {"ok": True}

        body = request(None)
        with mock.patch.object(reorder, "_call_gemini", fake):
            self.assertEqual(reorder.call_gemini(body, "m", "k"), {"ok": True})
        self.assertEqual(len(sent), 2)
        self.assertNotIn("thinkingConfig", sent[1])

    def test_other_errors_are_not_retried(self) -> None:
        body = request(None)
        with mock.patch.object(reorder, "_call_gemini", side_effect=http_error(403, "denied", "Gemini")) as call:
            with self.assertRaises(Exception):
                reorder.call_gemini(body, "m", "k")
        self.assertEqual(call.call_count, 1)


class SelfCheckTest(unittest.TestCase):
    def test_prompts_ask_to_check_every_active_rule(self) -> None:
        scenes = [{"scene_number": n, "duration": 3.0, "start": 3.0 * (n - 1), "end": 3.0 * n} for n in range(1, 11)]
        values = reorder.rule_values(scenes, reorder.video_policy(scenes, None))
        check = values["self_check"]
        self.assertIn("TỰ KIỂM TRA TRƯỚC KHI TRẢ LỜI", check)
        self.assertIn("Tổng thời lượng", check)
        self.assertIn("Đoạn trùng giữa hai video", check)
        self.assertIn("rà lại TỪ ĐẦU", check)
        prompt = reorder.PROMPT.format(audio_note="", durations="", total=30.0, **values)
        self.assertIn(check, prompt)
        fix = reorder.FIX_PROMPT.format(problems="- x", **values)
        self.assertIn("rà lại TỪ ĐẦU từng video theo danh sách: tổng thời lượng, lặp scene", fix)
        self.assertNotIn("{", fix)

    def test_default_level_is_medium(self) -> None:
        self.assertEqual(reorder.DEFAULT_THINKING_LEVEL, "medium")

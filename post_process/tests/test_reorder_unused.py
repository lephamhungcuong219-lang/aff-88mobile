"""gemini_reorder: "try to use every scene" - scenes left out up to UNUSED_OK_RATIO of the source are no problem."""

import unittest

from post_process import gemini_reorder as reorder
from post_process.gemini_reorder import UNUSED_PREFIX, find_problems, unused_scenes

# 10 scenes of 3s = 30s of source: up to 3s (10%) may be left out
SCENES = [{"scene_number": n, "duration": 3.0} for n in range(1, 11)]
POLICY = {"count": None, "cover_all": True}


def plan(*videos: list[int]) -> dict:
    return {"videos": [{"video_index": i, "scenes": [{"scene_number": n} for n in v]} for i, v in enumerate(videos, 1)]}


def coverage(problems: list[str]) -> list[str]:
    return [p for p in problems if p.startswith(UNUSED_PREFIX)]


class TryToUseAllScenesTest(unittest.TestCase):
    def test_unused_scenes(self) -> None:
        self.assertEqual(unused_scenes(plan([1, 2, 3, 4, 5], [6, 7, 8]), SCENES), [9, 10])

    def test_within_tolerance_is_no_problem(self) -> None:
        self.assertEqual(coverage(find_problems(plan([1, 2, 3, 4, 5], [6, 7, 8, 9]), SCENES, POLICY)), [])

    def test_over_tolerance_still_a_problem(self) -> None:
        problems = coverage(find_problems(plan([1, 2, 3, 4, 5], [6, 7, 8]), SCENES, POLICY))
        self.assertEqual(len(problems), 1)
        self.assertIn("[9, 10]", problems[0])
        self.assertIn("6.0 giây", problems[0])

    def test_tolerance_from_admin_setting(self) -> None:
        old = reorder.UNUSED_OK_RATIO
        try:
            reorder.UNUSED_OK_RATIO = 0.25  # 7.5s of 30s
            self.assertEqual(coverage(find_problems(plan([1, 2, 3, 4, 5], [6, 7, 8]), SCENES, POLICY)), [])
            reorder.UNUSED_OK_RATIO = 0.0
            self.assertEqual(len(coverage(find_problems(plan([1, 2, 3, 4, 5], [6, 7, 8, 9]), SCENES, POLICY))), 1)
        finally:
            reorder.UNUSED_OK_RATIO = old

    def test_rule_off(self) -> None:
        self.assertEqual(coverage(find_problems(plan([1, 2]), SCENES, {**POLICY, "cover_all": False})), [])

    def test_prompt_asks_to_try(self) -> None:
        rule = reorder.rule_values(SCENES, {**POLICY, "count_rule": "", "count_fix": ""})["coverage_rule"]
        self.assertIn("CỐ GẮNG dùng mọi scene", rule)
        self.assertIn("10% thời lượng video gốc (khoảng 3.0 giây)", rule)


if __name__ == "__main__":
    unittest.main()

import contextlib
import io
import json
import unittest

from post_process.gemini_usage import report_usage, usage_counts


class UsageCountsTest(unittest.TestCase):
    def test_generate_content(self):
        response = {"usageMetadata": {"promptTokenCount": 1000, "cachedContentTokenCount": 200,
                                      "candidatesTokenCount": 50, "thoughtsTokenCount": 30, "totalTokenCount": 1080}}
        self.assertEqual(usage_counts(response), {"input": 1000, "cached": 200, "output": 50, "thoughts": 30})

    def test_interactions(self):
        response = {"usage": {"total_input_tokens": 120, "total_output_tokens": 900, "total_tokens": 1020}}
        self.assertEqual(usage_counts(response), {"input": 120, "cached": 0, "output": 900, "thoughts": 0})

    def test_no_usage(self):
        self.assertIsNone(usage_counts({"candidates": []}))
        self.assertIsNone(usage_counts(None))

    def test_line_on_stderr(self):
        err, out = io.StringIO(), io.StringIO()
        with contextlib.redirect_stderr(err), contextlib.redirect_stdout(out):
            report_usage("gemini-3.8-flash", {"usageMetadata": {"promptTokenCount": 10, "candidatesTokenCount": 2}})
            report_usage("gemini-3.8-flash", {})
        self.assertEqual(out.getvalue(), "")
        lines = err.getvalue().splitlines()
        self.assertEqual(len(lines), 1)
        self.assertTrue(lines[0].startswith("gemini_usage:"))
        self.assertEqual(json.loads(lines[0][len("gemini_usage:"):]),
                         {"model": "gemini-3.8-flash", "input": 10, "cached": 0, "output": 2, "thoughts": 0})


if __name__ == "__main__":
    unittest.main()

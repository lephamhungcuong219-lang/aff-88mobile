"""gemini_errors.http_error: HTTP status → error code apps/api acts on (key rotation, message shown)."""

import unittest

from post_process.errors import E_AUTH, E_BAD_REQUEST, E_QUOTA, E_SERVER
from post_process.gemini_errors import http_error

PREPAY = '{"error": {"code": 402, "message": "Your prepayment credits are depleted. Please go to AI Studio."}}'


class HttpErrorTest(unittest.TestCase):
    def test_402_is_out_of_credit(self) -> None:
        error = http_error(402, PREPAY, "Gemini")
        self.assertEqual(error.code, E_QUOTA)
        self.assertEqual(error.params, {"service": "Gemini", "status": 402})
        self.assertIn("prepayment credits are depleted", str(error))

    def test_other_codes_unchanged(self) -> None:
        self.assertEqual(http_error(403, "{}", "Gemini").code, E_AUTH)
        self.assertEqual(http_error(400, "{}", "Gemini").code, E_BAD_REQUEST)
        self.assertEqual(http_error(503, "{}", "Gemini").code, E_SERVER)


if __name__ == "__main__":
    unittest.main()

"""Gemini / HTTP errors for the scripts that call Gemini, on top of errors.py (codes, two-line error output).

Every failure is written to stderr by format_error() as the two lines described in errors.py:

    error:E_QUOTA_DAILY {"retry_after": 1651}
    [gemini_tts] E_QUOTA_DAILY: ... retry_after=1651s

E_QUOTA_DAILY: daily request limit of the model reached: no retry, stops at once. The message ends with
"retry_after=<seconds>s" when Google says it (apps/api reads it to rest the Acme key).
"""

import re

try:  # python -m post_process.<script>
    from post_process.errors import (E_AUTH, E_BAD_REQUEST, E_INPUT, E_INVALID_ANSWER, E_NETWORK, E_NO_OUTPUT,
                                     E_QUOTA, E_QUOTA_DAILY, E_RATE_LIMIT, E_SERVER, E_TOO_LONG, E_UNEXPECTED, ScriptError,
                                     error_lines)
except ImportError:  # python post_process/<script>.py
    from errors import (E_AUTH, E_BAD_REQUEST, E_INPUT, E_INVALID_ANSWER, E_NETWORK, E_NO_OUTPUT, E_QUOTA, E_QUOTA_DAILY,
                        E_RATE_LIMIT, E_SERVER, E_TOO_LONG, E_UNEXPECTED, ScriptError, error_lines)

__all__ = ["E_AUTH", "E_BAD_REQUEST", "E_INPUT", "E_INVALID_ANSWER", "E_NETWORK", "E_NO_OUTPUT", "E_QUOTA", "E_QUOTA_DAILY",
           "E_RATE_LIMIT", "E_SERVER", "E_TOO_LONG", "E_UNEXPECTED", "GeminiError", "format_error", "http_error",
           "is_daily_quota", "parse_retry_after", "short_message"]


class GeminiError(ScriptError):
    """A failure with an error code (errors.py) and a reason for the log.
    Positional code for the existing call sites: GeminiError(message, E_AUTH)."""

    default_code = E_INPUT


def parse_retry_after(detail: str) -> float | None:
    """Seconds from Google's 'retry in 27m31s' / 'retry in 41s' / 'retry in 1h2m', or None."""
    match = re.search(r"retry in\s*((?:\d+(?:\.\d+)?\s*[hms]\s*)+)", detail, re.IGNORECASE)
    if not match:
        return None
    seconds = 0.0
    for value, unit in re.findall(r"(\d+(?:\.\d+)?)\s*([hms])", match.group(1).lower()):
        seconds += float(value) * {"h": 3600, "m": 60, "s": 1}[unit]
    return seconds


def is_daily_quota(detail: str) -> bool:
    """True when a 429 is about the per-day limit (waiting minutes inside a run is pointless)."""
    text = detail.lower()
    return "per day" in text or "requests per day" in text or "daily" in text


def short_message(detail: str) -> str:
    """The 'message' field of a Gemini error body, else the raw text (shortened)."""
    match = re.search(r'"message"\s*:\s*"((?:[^"\\]|\\.)*)"', detail)
    return (match.group(1) if match else detail).strip()[:500]


def http_error(status: int, detail: str, service: str) -> GeminiError:
    """Map a final (non-retried) HTTP error to a GeminiError."""
    message = short_message(detail)
    if status == 429:
        if is_daily_quota(detail):
            wait = parse_retry_after(detail)
            suffix = f"; retry_after={wait:.0f}s" if wait is not None else ""
            return GeminiError(f"{service}: daily limit reached: {message}{suffix}", E_QUOTA_DAILY,
                               service=service, retry_after=round(wait) if wait is not None else None)
        return GeminiError(f"{service}: rate limit still hit after retries: {message}", E_RATE_LIMIT, service=service)
    if status == 402:
        # prepaid credit used up (AI Studio prepay) / billing problem: another key may still have credit
        return GeminiError(f"{service}: HTTP 402, out of credit: {message}", E_QUOTA, service=service, status=status)
    if status in (401, 403):
        return GeminiError(f"{service}: HTTP {status}: {message}", E_AUTH, service=service, status=status)
    if status >= 500:
        return GeminiError(f"{service}: HTTP {status} after retries: {message}", E_SERVER, service=service, status=status)
    return GeminiError(f"{service}: HTTP {status}: {message}", E_BAD_REQUEST, service=service, status=status)


def format_error(script: str, error: BaseException) -> str:
    """The two error lines of errors.py, joined: print(format_error(...), file=sys.stderr)."""
    return "\n".join(error_lines(script, error))

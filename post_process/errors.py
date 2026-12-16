"""Error codes shared by every post_process script.

A failing script writes TWO lines to stderr, then `fail` on stdout:

    error:E_MISSING_FILE {"file": "tts.json"}     <- for apps/api: code + parameters (JSON), read by the UI
    [compose_videos] E_MISSING_FILE: tts.json not found: C:\\...   <- for people reading the log (English)

The UI never shows the English message as the explanation: it looks the code up in its own dictionary
(apps/web/src/i18n, `errors`) and fills in the parameters, so the text follows the user's language.
When you add a code here, add it to both en.ts and vi.ts too. Parameters are short, plain values
(file name, video number), never secrets or whole paths.

    E_INPUT              a setting or argument is invalid
    E_MISSING_FILE       a file / folder this step needs is missing (usually: an earlier step did not finish)
    E_AMBIGUOUS_FILE     several files match where exactly one was expected
    E_BAD_FILE           a file exists but cannot be read (broken video, invalid JSON, plan without scenes)
    E_FFMPEG             ffmpeg / ffprobe failed
    E_OUTPUT_CHECK       the result failed its self-check (wrong duration, clip count)
    E_FONT               no font for the subtitles
    E_SUBTITLE_TOO_LONG  a subtitle line does not fit on the video
    E_DOWNLOAD           downloading the source video / music failed
    E_DISK               the output could not be written (disk full, permission)
    -- Gemini (gemini_errors.py adds the HTTP mapping) --
    E_QUOTA_DAILY        daily request limit reached; the message ends with "retry_after=<seconds>s" when known
    E_RATE_LIMIT         per-minute limit still hit after all retries
    E_AUTH               API key missing / invalid / not allowed
    E_QUOTA              account out of credit (HTTP 402: Gemini prepaid credit used up, Apify monthly limit)
    E_BAD_REQUEST        request refused (HTTP 400/404: wrong model name, bad input)
    E_SERVER             provider server error (HTTP 5xx) after all retries
    E_NETWORK            provider not reachable after all retries
    E_NO_OUTPUT          the answer came back without the expected content
    E_INVALID_ANSWER     the answer broke the rules after all correction attempts
    E_TOO_LONG           the voice does not fit in the video even at the maximum speed-up
    E_NO_GOOD_VIDEOS     --salvage found no video that is fine (continuation.py)
    E_UNEXPECTED         anything else (a bug)
"""

from __future__ import annotations

import json
import sys

E_INPUT = "E_INPUT"
E_MISSING_FILE = "E_MISSING_FILE"
E_AMBIGUOUS_FILE = "E_AMBIGUOUS_FILE"
E_BAD_FILE = "E_BAD_FILE"
E_FFMPEG = "E_FFMPEG"
E_OUTPUT_CHECK = "E_OUTPUT_CHECK"
E_FONT = "E_FONT"
E_SUBTITLE_TOO_LONG = "E_SUBTITLE_TOO_LONG"
E_DOWNLOAD = "E_DOWNLOAD"
E_DISK = "E_DISK"
E_QUOTA_DAILY = "E_QUOTA_DAILY"
E_RATE_LIMIT = "E_RATE_LIMIT"
E_AUTH = "E_AUTH"
E_QUOTA = "E_QUOTA"
E_BAD_REQUEST = "E_BAD_REQUEST"
E_SERVER = "E_SERVER"
E_NETWORK = "E_NETWORK"
E_NO_OUTPUT = "E_NO_OUTPUT"
E_INVALID_ANSWER = "E_INVALID_ANSWER"
E_TOO_LONG = "E_TOO_LONG"
E_NO_GOOD_VIDEOS = "E_NO_GOOD_VIDEOS"
E_UNEXPECTED = "E_UNEXPECTED"


class ScriptError(Exception):
    """A failure with a code, an English message for the log, and parameters for the UI.

    Subclasses set `default_code` for the code used when none is given."""

    default_code = E_INPUT

    def __init__(self, message: str, code: str | None = None, **params: object) -> None:
        super().__init__(message)
        self.code = code or self.default_code
        self.params = {k: v for k, v in params.items() if v is not None}


def error_lines(script: str, error: BaseException) -> list[str]:
    """The two stderr lines for `error` (see the module docstring)."""
    if isinstance(error, ScriptError):
        code, params, message = error.code, error.params, str(error)
    elif isinstance(error, OSError) and not hasattr(error, "code"):
        code, params, message = E_DISK, {}, str(error) or repr(error)
    else:
        code, params, message = getattr(error, "code", E_UNEXPECTED), getattr(error, "params", {}), str(error) or repr(error)
        if code == E_UNEXPECTED:
            message = repr(error)
    payload = json.dumps(params, ensure_ascii=False, default=str) if params else ""
    return [f"error:{code}{' ' + payload if payload else ''}", f"[{script}] {code}: {message}"]


def report(script: str, error: BaseException) -> None:
    """Write the error lines to stderr (the step goes on: e.g. one failed video among several)."""
    for line in error_lines(script, error):
        print(line, file=sys.stderr, flush=True)


def fail(script: str, error: BaseException) -> int:
    """Report `error`, print `fail` on stdout and return exit code 1: `return fail(...)` in main()."""
    report(script, error)
    print("fail", flush=True)
    return 1

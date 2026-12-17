"""Token usage of each Gemini call, as one stderr line apps/api stores to measure the real Gemini cost:

    gemini_usage:{"model": "gemini-3.8-flash", "input": 81234, "cached": 0, "output": 2345, "thoughts": 1200}

    input     prompt tokens, cached ones included
    cached    part of `input` served from the context cache (billed at the cached rate)
    output    answer tokens (text, or audio for TTS), thoughts not included
    thoughts  thinking tokens (billed as output)

Reported for every answer Gemini sends back, valid or not: Google bills it either way.
Requests that fail with an HTTP error are not billed and not reported.
stdout is untouched (it carries the dir:/json:/mp4: results).
"""

from __future__ import annotations

import json
import sys
import threading

_lock = threading.Lock()


def _int(value) -> int:
    return value if isinstance(value, int) and value > 0 else 0


def usage_counts(response: dict) -> dict | None:
    """Token counts of a generateContent answer (usageMetadata) or an Interactions answer (usage)."""
    if not isinstance(response, dict):
        return None
    meta = response.get("usageMetadata")
    if isinstance(meta, dict):
        return {
            "input": _int(meta.get("promptTokenCount")) + _int(meta.get("toolUsePromptTokenCount")),
            "cached": _int(meta.get("cachedContentTokenCount")),
            "output": _int(meta.get("candidatesTokenCount")),
            "thoughts": _int(meta.get("thoughtsTokenCount")),
        }
    usage = response.get("usage")
    if isinstance(usage, dict):
        return {
            "input": _int(usage.get("total_input_tokens")) + _int(usage.get("total_tool_use_tokens")),
            "cached": _int(usage.get("total_cached_tokens")),
            "output": _int(usage.get("total_output_tokens")),
            "thoughts": _int(usage.get("total_thought_tokens")),
        }
    return None


def report_usage(model: str, response: dict) -> None:
    """Print the gemini_usage: line for one answer (nothing when the answer has no usage block)."""
    counts = usage_counts(response)
    if counts is None:
        return
    line = "gemini_usage:" + json.dumps({"model": model, **counts})
    with _lock:  # gemini_tts calls Gemini from several threads
        print(line, file=sys.stderr, flush=True)

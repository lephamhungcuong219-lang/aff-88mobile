"""Carry the result of a Gemini step into its next run.

The app (apps/api) runs every Gemini step with ONE Gemini call per run (per video for the
voice-over and the voice): environment GEMINI_ANSWER_ATTEMPTS=1. When the answer breaks the
rules, the step fails; the next run of the step (started by the user, or automatically when the
"auto re-run" switch is on) passes --continue and goes on from where the last one stopped
instead of starting over:

    gemini_reorder    sends the problems of the last plan back in the same conversation
    gemini_voiceover  keeps the videos already accepted, fixes the others in their conversation
    gemini_tts        keeps the voices already made, asks the too-long ones to read faster

What is carried is only used when the request is still the same (same settings, same inputs):
`fingerprint` of the request is stored with it. Without --continue a step starts from scratch.

Run by hand (no GEMINI_ANSWER_ATTEMPTS), the scripts keep their own correction loops.

Keeping only the good videos (--salvage): when a step has used all its runs, the user can go on with
the videos that are fine instead of starting over. A failing run reports how many there are on stderr:

    salvage:{"good": 2, "total": 4}

and the run with --salvage makes NO Gemini call: it keeps those videos from what the previous runs
left (the last plan, the accepted voice-overs, the voices already made) and writes the step's output
with only them. No good video -> E_NO_GOOD_VIDEOS.
"""

from __future__ import annotations

import hashlib
import json
import os
import sys
from pathlib import Path


def answer_attempts(default: int) -> int:
    """Gemini answers allowed per run (per video): GEMINI_ANSWER_ATTEMPTS, else `default`."""
    try:
        value = int(os.environ.get("GEMINI_ANSWER_ATTEMPTS", "").strip())
    except ValueError:
        return default
    return value if value >= 1 else default


def fingerprint(data: object) -> str:
    """Short hash of a request: what is carried only applies to the same request."""
    raw = json.dumps(data, sort_keys=True, ensure_ascii=False, default=str).encode("utf-8")
    return hashlib.sha256(raw).hexdigest()[:20]


def report_salvage(good: int, total: int) -> None:
    """stderr line for apps/api: how many videos --salvage would keep."""
    print(f"salvage:{json.dumps({'good': good, 'total': total})}", file=sys.stderr, flush=True)


def load_state(path: Path) -> dict:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return {}
    return data if isinstance(data, dict) else {}


def save_state(path: Path, data: dict) -> None:
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.replace(path)

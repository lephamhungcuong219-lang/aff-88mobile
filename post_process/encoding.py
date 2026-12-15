"""Shared ffmpeg encoder settings.

FFMPEG_THREADS (set by apps/api for every step): how many threads one x264 encode may use. The API
splits the CPU cores between the runs it executes at the same time (PIPELINE_CONCURRENCY), so two
runs encoding at once don't each grab every core. Unset or 0 = ffmpeg's own choice (all cores).
"""

import os


def ffmpeg_threads() -> list[str]:
    value = os.environ.get("FFMPEG_THREADS", "").strip()
    return ["-threads", value] if value.isdigit() and int(value) > 0 else []

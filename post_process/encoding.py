"""Shared ffmpeg encoder settings and the H.264 check of the source video.

FFMPEG_THREADS (set by apps/api for every step): how many threads one x264 encode may use. The API
splits the CPU cores between the CPU tasks it runs at the same time (PIPELINE_CONCURRENCY), so two
tasks encoding at once don't each grab every core. Unset or 0 = ffmpeg's own choice (all cores).
"""

import os
import subprocess
from pathlib import Path

try:  # python -m post_process.*
    from post_process.errors import E_DOWNLOAD, E_FFMPEG, ScriptError
except ImportError:  # python post_process/*.py
    from errors import E_DOWNLOAD, E_FFMPEG, ScriptError


def ffmpeg_threads() -> list[str]:
    value = os.environ.get("FFMPEG_THREADS", "").strip()
    return ["-threads", value] if value.isdigit() and int(value) > 0 else []


def video_codec(path: Path, code: str = E_DOWNLOAD) -> str:
    """Return the codec name of the first video stream (e.g. 'hevc', 'h264'); `code` = error code if unreadable."""
    result = subprocess.run(
        ["ffprobe", "-v", "error", "-select_streams", "v:0",
         "-show_entries", "stream=codec_name", "-of", "default=nw=1:nk=1", str(path)],
        capture_output=True, text=True, errors="replace", check=False,
    )
    codec = result.stdout.strip()
    if result.returncode != 0 or not codec:
        raise ScriptError(f"ffprobe could not read a video stream in {path}: {result.stderr.strip()}", code, file=path.name)
    return codec


def reencode_to_h264(source: Path, target: Path) -> None:
    """Re-encode to H.264/AAC MP4 with faststart (plays in browsers and players). source may equal target."""
    tmp = target.with_name(target.stem + ".encoding.mp4")
    command = [
        "ffmpeg", "-hide_banner", "-loglevel", "error", "-y",
        "-i", str(source),
        "-map", "0:v:0", "-map", "0:a?",
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p", *ffmpeg_threads(),
        "-c:a", "aac", "-b:a", "192k",
        "-movflags", "+faststart",
        str(tmp),
    ]
    result = subprocess.run(command, capture_output=True, text=True, errors="replace", check=False)
    if result.returncode != 0:
        tmp.unlink(missing_ok=True)
        raise ScriptError(f"ffmpeg re-encode failed for {source}:\n{result.stderr.strip()}", E_FFMPEG, file=source.name)
    tmp.replace(target)


def ensure_h264(video: Path, log=lambda message: None) -> bool:
    """HEVC source (Douyin often serves it): re-encode in place to H.264. Returns True if it re-encoded.

    Done by the first CPU step (split_video) instead of download_media, so downloading only waits on the
    network and does not hold a CPU slot of the API's scheduler.
    """
    codec = video_codec(video, E_FFMPEG)
    if codec != "hevc":
        return False
    log("video is HEVC, re-encoding to H.264")
    reencode_to_h264(video, video)
    return True

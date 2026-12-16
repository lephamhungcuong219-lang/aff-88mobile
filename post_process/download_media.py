#!/usr/bin/env python3
"""Download a video and its music, re-encoding HEVC video to H.264.

Usage:
    python download_media.py <aweme_id> <video_url> <music_url> <output_dir>

Files:
    <output_dir>/<aweme_id>.mp4
    <output_dir>/<aweme_id>.mp3

If the downloaded video is HEVC (H.265), it is re-encoded to H.264 + AAC MP4,
which plays everywhere, and the HEVC download is deleted. Other codecs are
kept as downloaded.

Stdout: 'mp4:<absolute path of the final mp4>' on success, or exactly 'fail'.
Stderr: progress and the reason for a failure (human-readable).
Exit code: 0 for success, 1 for failure.
"""

import argparse
import re
import shutil
import sys
import time
import urllib.request
from pathlib import Path
from urllib.error import HTTPError, URLError

try:  # python -m post_process.download_media
    from post_process.errors import E_DOWNLOAD, E_INPUT, ScriptError, fail
    from post_process.encoding import reencode_to_h264, video_codec
except ImportError:  # python post_process/download_media.py
    from errors import E_DOWNLOAD, E_INPUT, ScriptError, fail
    from encoding import reencode_to_h264, video_codec

# Douyin's CDN rejects requests without a browser-like User-Agent and Referer.
HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/130.0 Safari/537.36"
    ),
    "Referer": "https://www.douyin.com/",
}
TIMEOUT_S = 60
CHUNK = 1 << 16
# Network hiccups (DNS "Try again", reset connection, CDN 5xx) pass in seconds: wait, then try again.
# HTTP 4xx (expired or wrong link) will not get better and fails at once.
RETRY_WAITS_S = (2, 5, 10)
RETRY_HTTP = {408, 425, 429, 500, 502, 503, 504}



class MediaError(ScriptError):
    """A failure with an error code (errors.py) and a reason for the log."""

    default_code = E_INPUT


def log(message: str) -> None:
    print(f"[download_media] {message}", file=sys.stderr)


def download_once(url: str, target: Path) -> None:
    """Stream url to target via a .part file so failures leave no half file."""
    part = target.with_name(target.name + ".part")
    request = urllib.request.Request(url, headers=HEADERS)
    try:
        with urllib.request.urlopen(request, timeout=TIMEOUT_S) as response, part.open("wb") as f:
            shutil.copyfileobj(response, f, CHUNK)
        if part.stat().st_size == 0:
            raise MediaError(f"Empty response from {url}", E_DOWNLOAD)
        part.replace(target)
    except (URLError, OSError, TimeoutError, ValueError) as exc:
        part.unlink(missing_ok=True)
        raise MediaError(f"Download failed ({exc}) for {url}", E_DOWNLOAD) from exc
    except BaseException:
        part.unlink(missing_ok=True)
        raise


def is_transient(error: MediaError) -> bool:
    """A failure worth another try: network error, timeout, empty answer, CDN 5xx / 429. Not a 4xx or bad URL."""
    cause = error.__cause__
    if isinstance(cause, HTTPError):
        return cause.code in RETRY_HTTP
    if isinstance(cause, ValueError):  # malformed URL
        return False
    return True


def download(url: str, target: Path, waits: tuple[float, ...] = RETRY_WAITS_S) -> None:
    """download_once, tried again after each wait in `waits` when the failure is transient."""
    for attempt, wait in enumerate((*waits, None), start=1):
        try:
            download_once(url, target)
            return
        except MediaError as exc:
            if wait is None or not is_transient(exc):
                raise
            log(f"attempt {attempt} failed ({exc.__cause__ or exc}), trying again in {wait:g}s")
            time.sleep(wait)


def safe_name(value: str) -> str:
    """Use the id as a filename; reject anything that could escape the folder."""
    name = value.strip()
    if not re.fullmatch(r"[A-Za-z0-9_-]+", name):
        raise MediaError(f"awemeId must contain only letters, digits, '_' or '-': {value!r}")
    return name


def fetch_video(url: str, video: Path, reencode: bool = True) -> None:
    # Downloaded file is temporary: deleted after a HEVC re-encode (or on error).
    raw = video.with_name(video.stem + ".download.mp4")
    try:
        download(url, raw)
        codec = video_codec(raw)
        if codec == "hevc" and not reencode:
            log("video is HEVC, kept as is: split_video re-encodes it (--defer-reencode)")
            raw.replace(video)
        elif codec == "hevc":
            log("video is HEVC, re-encoding to H.264")
            reencode_to_h264(raw, video)
        else:
            log(f"video codec is {codec}, keeping as is")
            raw.replace(video)
    finally:
        raw.unlink(missing_ok=True)


def main() -> int:
    parser = argparse.ArgumentParser(description="Download a video and its music; re-encode HEVC to H.264.")
    parser.add_argument("aweme_id", help="awemeId, used as the file name")
    parser.add_argument("video_url", help="URL of the video (e.g. videoUrlNoWatermark)")
    parser.add_argument("music_url", help="URL of the music file (e.g. musicUrl)")
    parser.add_argument("output_dir", type=Path, help="Directory for all downloaded files")
    parser.add_argument("--defer-reencode", action="store_true",
                        help="Keep a HEVC video as is (the API's split_video step re-encodes it on a CPU slot)")
    args = parser.parse_args()

    out_dir = args.output_dir.expanduser().resolve()
    try:
        name = safe_name(args.aweme_id)
        out_dir.mkdir(parents=True, exist_ok=True)
        video = out_dir / f"{name}.mp4"
        fetch_video(args.video_url, video, reencode=not args.defer_reencode)
        download(args.music_url, out_dir / f"{name}.mp3")
    except Exception as exc:  # noqa: BLE001 - always answer done/fail; not a MediaError -> E_UNEXPECTED
        return fail("download_media", exc)

    print(f"mp4:{video}")
    return 0


if __name__ == "__main__":
    sys.exit(main())

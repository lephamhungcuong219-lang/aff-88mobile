"""Subtitle font and ffmpeg filter paths that work in the container and on a local machine.

The font: COMPOSE_FONT_FILE (environment) if set, else the first bold sans font that exists:
Noto Sans Bold of the container (Alpine font-noto) or of Debian/Ubuntu, then the bold system fonts
of Windows / macOS (all of them cover Vietnamese).
"""

from __future__ import annotations

import os
from pathlib import Path

CANDIDATES = [
    "/usr/share/fonts/noto/NotoSans-Bold.ttf",                   # Alpine (Dockerfile: font-noto)
    "/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf",          # Debian / Ubuntu (fonts-noto-core)
    "C:/Windows/Fonts/NotoSans-Bold.ttf",                        # Windows, if Noto Sans is installed
    "C:/Windows/Fonts/arialbd.ttf",                              # Windows: Arial Bold
    "C:/Windows/Fonts/segoeuib.ttf",                             # Windows: Segoe UI Bold
    "/System/Library/Fonts/Supplemental/Arial Bold.ttf",         # macOS
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",      # most Linux distributions
]


def subtitle_font() -> Path | None:
    """The font file to draw subtitles with, or None when there is none."""
    configured = os.environ.get("COMPOSE_FONT_FILE", "").strip()
    if configured:
        path = Path(configured).expanduser()
        return path if path.is_file() else None
    return next((Path(c) for c in CANDIDATES if Path(c).is_file()), None)


def filter_path(path: Path) -> str:
    """A file path as an ffmpeg filter option value (fontfile=, textfile=...).

    Two levels of escaping: inside the option value ':' and '\\' and "'" are escaped (a Windows drive
    "C:" would otherwise end the option), and the whole value is quoted for the filtergraph parser,
    which would otherwise remove those backslashes before the option parser sees them.
    """
    value = str(path).replace("\\", "/")
    value = value.replace("'", "\\'").replace(":", "\\:")
    return "'" + value.replace("'", "'\\''") + "'"

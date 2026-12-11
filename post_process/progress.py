"""Progress lines for apps/api: one line on stderr that the UI shows as a progress bar on the step.

    progress:3/12 split.cut 3 12    -> 25%, with the note
    progress:- split.detect         -> no number yet, only the note

stdout is untouched (it carries the dir:/json:/mp4: results), so the n8n flow is not affected.
A note is a message key plus space-separated arguments ("split.cut 3 12"), not text: the web app
translates it into the user's language (apps/web/src/i18n, `progress`). Add new keys there too.
"""

from __future__ import annotations

import sys
import time

_last = 0.0


def progress(current: int | None = None, total: int | None = None, note: str = "", *, every: float = 0.0) -> None:
    """Report progress. `every` > 0: skip the line if the last one was less than that many seconds ago
    (for tight loops), except for the last item."""
    global _last
    now = time.monotonic()
    last_item = current is not None and total is not None and current >= total
    if every and not last_item and now - _last < every:
        return
    _last = now
    count = f"{current}/{total}" if current is not None and total else "-"
    note = " ".join(note.split())
    print(f"progress:{count}{' ' + note if note else ''}", file=sys.stderr, flush=True)

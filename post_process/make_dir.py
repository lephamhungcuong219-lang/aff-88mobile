#!/usr/bin/env python3
"""Create a job directory and its standard subdirectories.

Usage:
    python make_dir.py <dir_path>

Creates (parents included, like mkdir -p):
    <dir_path>/input
    <dir_path>/output
    <dir_path>/temp

Stdout: exactly 'done' or 'fail'.
Stderr: the reason for a failure (human-readable).
Exit code: 0 for success, 1 for failure.

Directories that already exist count as success. Missing parents (e.g. /data/media
and /data/media/jobs) are created too.
"""

import argparse
import os
import sys
from pathlib import Path

try:  # python -m post_process.make_dir
    from post_process.errors import E_DISK, error_lines
except ImportError:  # python post_process/make_dir.py
    from errors import E_DISK, error_lines

SUBDIRS = ("input", "output", "temp")


def fail(reason: str) -> int:
    """Report a failure (E_DISK, see errors.py) to stderr, 'fail' to stdout."""
    for line in error_lines("make_dir", OSError(reason)):
        print(line, file=sys.stderr)
    print("fail")
    return 1


def broken_mount(path: Path) -> Path | None:
    """The first parent that the system lists but cannot open, or None."""
    for parent in reversed(path.parents):
        try:
            os.stat(parent)
        except FileNotFoundError:
            if parent.name in os.listdir(parent.parent):
                return parent
            return None
        except OSError:
            return parent
    return None


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Create a directory with input/output/temp subdirectories (like mkdir -p)."
    )
    parser.add_argument("dir_path", type=Path, help="Path of the base directory to create")
    args = parser.parse_args()

    base = args.dir_path.expanduser().resolve()

    for path in (base, *(base / name for name in SUBDIRS)):
        if path.exists() and not path.is_dir():
            return fail(f"Path exists but is not a directory: {path}")
        try:
            path.mkdir(parents=True, exist_ok=True)  # creates every missing parent too
        except OSError as exc:
            broken = broken_mount(path)
            if broken:
                return fail(f"Could not create {path}: {broken} is listed but cannot be opened. It is "
                            f"probably a bind mount whose host folder was deleted while the container was "
                            f"running: create the host folder again (./media) or restart the container")
            return fail(f"Could not create {path}: {exc}")

    print("done")
    return 0


if __name__ == "__main__":
    sys.exit(main())

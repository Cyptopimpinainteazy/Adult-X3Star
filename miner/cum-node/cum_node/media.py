"""Ephemeral job media. Every job gets ~/work/jobs/<jobId>/ (0700) with in/ and out/.

- Inputs are streamed straight to disk in in/, sha256-verified, never logged.
- The whole dir is wiped on completion, cancel, revocation, crash (finally:), and swept at startup
  (covers kill -9 / power loss). Put work_dir/jobs on tmpfs in production (see docker-compose).
- wipe() zero-fills small files before unlinking (best effort; SSD/journaling make this advisory,
  which is why tmpfs is recommended).
"""

from __future__ import annotations

import os
import re
import shutil
import threading
from pathlib import Path

_SAFE = re.compile(r"[^A-Za-z0-9._-]")
ZERO_FILL_MAX = 64 * 1024 * 1024


def safe_name(name: str) -> str:
    return _SAFE.sub("_", name)[:120] or "media"


class JobTmp:
    def __init__(self, jobs_dir: Path, job_id: str) -> None:
        self.root = Path(jobs_dir) / safe_name(job_id)
        self.inp = self.root / "in"
        self.out = self.root / "out"
        self._lock = threading.Lock()
        self.wiped = False
        for d in (self.root, self.inp, self.out):
            d.mkdir(parents=True, exist_ok=True, mode=0o700)
            os.chmod(d, 0o700)

    def input_path(self, name: str) -> Path:
        return self.inp / safe_name(name)

    def output_path(self, name: str) -> Path:
        return self.out / safe_name(name)

    def wipe(self) -> bool:
        with self._lock:
            if self.root.exists():
                _zero_fill(self.root)
                shutil.rmtree(self.root, ignore_errors=True)
            self.wiped = not self.root.exists()
            return self.wiped


def _zero_fill(root: Path) -> None:
    for dirpath, _dirs, files in os.walk(root):
        for f in files:
            p = os.path.join(dirpath, f)
            try:
                size = os.path.getsize(p)
                if size <= ZERO_FILL_MAX:
                    with open(p, "r+b") as fh:
                        fh.write(b"\0" * size)
                        fh.flush()
                        os.fsync(fh.fileno())
            except OSError:
                pass


def sweep(jobs_dir: Path) -> int:
    """Delete every leftover job dir (startup)."""
    jobs_dir = Path(jobs_dir)
    if not jobs_dir.exists():
        jobs_dir.mkdir(parents=True, exist_ok=True, mode=0o700)
        return 0
    n = 0
    for child in jobs_dir.iterdir():
        if child.is_dir():
            _zero_fill(child)
        shutil.rmtree(child, ignore_errors=True) if child.is_dir() else child.unlink(missing_ok=True)
        n += 1
    return n

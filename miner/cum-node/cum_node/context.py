"""Per-job context shared by the worker, the heartbeat thread and the runner."""

from __future__ import annotations

import logging
import threading
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable, List, Optional

from .config import Config
from .forge_client import ForgeClient
from .media import JobTmp
from .probe import Capabilities


class JobStopped(Exception):
    """Raised inside runners when ctx.stop is set (revocation, cancel, heartbeat lost, shutdown)."""


@dataclass
class JobContext:
    job: dict
    tmp: JobTmp
    client: ForgeClient
    cfg: Config
    caps: Capabilities
    log: logging.Logger
    stop: threading.Event = field(default_factory=threading.Event)
    end_requested: threading.Event = field(default_factory=threading.Event)
    finished: threading.Event = field(default_factory=threading.Event)
    stop_reason: Optional[str] = None
    acked: bool = False
    state: str = "starting"
    progress: Optional[int] = None
    on_stop: List[Callable[["JobContext"], None]] = field(default_factory=list)
    _lock: threading.Lock = field(default_factory=threading.Lock)

    @property
    def job_id(self) -> str:
        return self.job["jobId"]

    @property
    def inputs(self) -> dict:
        return self.job.get("inputs") or {}

    @property
    def consent_token(self) -> Optional[str]:
        ref = self.job.get("consentRef")
        return ref.get("token") if ref else None

    def check(self) -> None:
        if self.stop.is_set():
            raise JobStopped(self.stop_reason or "stopped")

    def request_stop(self, reason: str) -> None:
        """Stop NOW: cancel runner work, wipe job media, ack to Forge. Idempotent, thread-safe."""
        with self._lock:
            if self.stop.is_set():
                return
            self.stop_reason = reason
            self.stop.set()
        self.log.warning("job %s stopping: %s", self.job_id, reason)
        for cb in list(self.on_stop):
            try:
                cb(self)
            except Exception:  # never let a runner hook block the wipe
                self.log.exception("stop hook failed")
        self.tmp.wipe()
        try:
            self.client.ack(self.job_id, "stopped", reason=reason, wiped=self.tmp.wiped)
            self.acked = True
        except Exception:
            self.log.warning("stop ack for %s failed; will retry from worker", self.job_id)

    def fetch_media(self, name: str) -> Path:
        """Download one consented input into this job's tmp dir (sha256-verified)."""
        self.check()
        entry = next((m for m in self.inputs.get("media", []) if m["name"] == name), None)
        if entry is None:
            raise KeyError(f"job has no media {name!r}")
        dest = self.tmp.input_path(name)
        self.client.download_media(self.job_id, name, entry["sha256"], dest)
        self.check()
        return dest

    def fetch_media_prefix(self, prefix: str) -> List[Path]:
        return [self.fetch_media(m["name"]) for m in self.inputs.get("media", []) if m["name"].startswith(prefix)]

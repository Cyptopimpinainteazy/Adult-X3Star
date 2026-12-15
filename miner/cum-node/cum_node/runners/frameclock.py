"""Frame clock for morph.stream: fixed-fps ticks on the shared session clock (session_pts_ms),
per-frame hooks (sink, lip-sync / voice A/V alignment) and the mid-stream switch crossfade."""

from __future__ import annotations

import time
from dataclasses import dataclass, field
from typing import Callable, List, Optional

FrameHook = Callable[[float, bytes], None]


@dataclass
class Crossfade:
    from_form: str
    to_form: str
    start_pts_ms: float
    duration_ms: float

    def alpha(self, pts_ms: float) -> float:
        if self.duration_ms <= 0:
            return 1.0
        return max(0.0, min(1.0, (pts_ms - self.start_pts_ms) / self.duration_ms))

    def done(self, pts_ms: float) -> bool:
        return self.alpha(pts_ms) >= 1.0


@dataclass
class FrameClock:
    fps: int = 25
    started: float = field(default_factory=time.monotonic)
    frame_no: int = 0
    hooks: List[FrameHook] = field(default_factory=list)
    video_offset_ms: float = 0.0

    @property
    def frame_ms(self) -> float:
        return 1000.0 / self.fps

    @property
    def pts_ms(self) -> float:
        return self.frame_no * self.frame_ms + self.video_offset_ms

    def wait_next(self, stop) -> bool:
        """Sleep until the next frame slot. Returns False if stop was set while waiting."""
        target = self.started + (self.frame_no + 1) * self.frame_ms / 1000.0
        delay = target - time.monotonic()
        if delay > 0 and stop.wait(delay):
            return False
        self.frame_no += 1
        return not stop.is_set()

    def emit(self, frame: bytes) -> None:
        for h in self.hooks:
            h(self.pts_ms, frame)

    def on_audio_pts(self, audio_pts_ms: float, rendered_pts_ms: float, max_drift_ms: float = 80.0) -> Optional[float]:
        """Voice service reports where audio landed; nudge video toward it (mirrors voice_service.sync.AVClock)."""
        drift = audio_pts_ms - rendered_pts_ms
        if abs(drift) > max_drift_ms:
            self.video_offset_ms += drift * 0.5
            return drift * 0.5
        return None

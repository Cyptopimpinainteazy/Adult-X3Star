"""A/V sync hooks between the voice stream and the video morph stream.

Both streams share one session clock (`session_pts_ms`, ms since session start, set by the morph
session on the miner). Every audio chunk gets a pts on that clock; the video morph worker
(LivePortrait, audio-driven lip motion) subscribes to the same hooks to align mouth motion and
to report its own video pts so we can correct drift.
"""

from __future__ import annotations

import time
from dataclasses import dataclass, field
from typing import Awaitable, Callable, List, Optional

from .adapters.base import AudioChunk

Hook = Callable[[str, AudioChunk], Awaitable[None]]


@dataclass
class AVClock:
    session_id: str
    started_at: float = field(default_factory=time.monotonic)
    cursor_ms: float = 0.0  # end of the last scheduled audio
    video_offset_ms: float = 0.0  # + means video runs behind audio
    max_drift_ms: float = 80.0  # lip-sync tolerance

    def now_ms(self) -> float:
        return (time.monotonic() - self.started_at) * 1000.0

    def begin_utterance(self, requested_pts_ms: Optional[float] = None) -> None:
        """Start a new utterance at the requested video pts (e.g. the frame the line should land on), never in the past."""
        target = requested_pts_ms if requested_pts_ms is not None else self.now_ms()
        self.cursor_ms = max(self.cursor_ms, target)

    def stamp(self, chunk: AudioChunk) -> AudioChunk:
        chunk.pts_ms = round(self.cursor_ms + self.video_offset_ms, 3)
        self.cursor_ms += chunk.duration_ms
        return chunk

    def on_video_pts(self, video_pts_ms: float, audio_pts_ms: float) -> float:
        """Video worker reports the pts it rendered for a given audio pts. Returns the applied correction."""
        drift = video_pts_ms - audio_pts_ms
        if abs(drift) > self.max_drift_ms:
            correction = drift * 0.5  # converge gradually, avoid audible jumps
            self.video_offset_ms += correction
            return correction
        return 0.0


@dataclass
class SyncHooks:
    """Fan-out of stamped audio chunks to subscribers (lip-sync driver, recorder, metrics)."""

    _hooks: List[Hook] = field(default_factory=list)

    def register(self, hook: Hook) -> None:
        self._hooks.append(hook)

    async def emit(self, session_id: str, chunk: AudioChunk) -> None:
        for h in self._hooks:
            await h(session_id, chunk)
        # TODO: publish {session_id, seq, pts_ms, duration_ms, visemes?} on the session's control
        # channel so the morph.stream miner job can drive LivePortrait / audio2face lip motion.

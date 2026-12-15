"""Voice runners: run services/voice adapters in-process (XTTS-v2 / Fish Speech / dev_tone).

The ~6 s reference clip is fetched per job into the job tmp dir (sha256 = the clip Forge verified
for the VoiceConsent), the speaker embedding is computed in memory, and both are gone when the job
ends. Embeddings are never uploaded or cached across jobs.
"""

from __future__ import annotations

import asyncio
import hashlib
import io
import json
import queue
import sys
import wave
from pathlib import Path
from typing import List, Optional

from ..context import JobContext, JobStopped
from ..receipt import Output, file_output
from .base import JobRunner


def load_adapter(ctx: JobContext):
    path = Path(ctx.cfg.voice_service_path)
    if path.exists() and str(path) not in sys.path:
        sys.path.insert(0, str(path))
    try:
        from voice_service.adapters import get_adapter  # type: ignore
    except ImportError as e:
        raise RuntimeError(f"voice_service not importable from {path}: {e}")
    engine = ctx.inputs.get("engine") or ctx.cfg.voice_engine
    device = "cpu" if ctx.cfg.dev_mode else "cuda"
    return engine, get_adapter(engine, model_dir=str(path / "models"), device=device)  # NotImplementedError until weights wired


def _embedding(ctx: JobContext):
    ref = ctx.job.get("consentRef") or {}
    if ref.get("kind") != "voice":
        raise PermissionError("voice job without a voice consentRef")
    clip_path = ctx.fetch_media("voice_reference")
    raw = clip_path.read_bytes()
    with wave.open(io.BytesIO(raw)) as w:
        sr, pcm = w.getframerate(), w.readframes(w.getnframes())
    engine, adapter = load_adapter(ctx)
    emb = adapter.clone_embedding(pcm, sr, consent_id=ref["consentId"], wallet=str(ctx.inputs.get("wallet", "")), clip_sha256=hashlib.sha256(raw).hexdigest())
    del raw, pcm
    return engine, adapter, emb, sr


class VoiceEnrollRunner(JobRunner):
    kind = "voice.enroll"

    def run(self, ctx: JobContext) -> List[Output]:
        ctx.state = "enroll"
        engine, adapter, emb, sr = _embedding(ctx)
        report = ctx.tmp.output_path("enroll_report.json")
        report.write_text(json.dumps({"engine": engine, "sample_rate": sr, "clip_sha256": emb.clip_sha256, "consent_id": emb.consent_id}, sort_keys=True))
        ctx.progress = 100
        return [file_output(report)]


class VoiceStreamRunner(JobRunner):
    kind = "voice.stream"

    def __init__(self) -> None:
        self.utterances: "queue.Queue[dict]" = queue.Queue()
        self.tips = None

    def on_control(self, ctx: JobContext, msg: dict) -> bool:
        t = msg.get("type")
        if t == "say":
            self.utterances.put(msg)
        elif t == "tip" and self.tips is not None:
            from voice_service.morph import TipEvent  # type: ignore

            self.tips.on_tip(TipEvent(session_id=ctx.job_id, amount=float(msg.get("amount", 0)) or 0.01, preset=msg.get("preset")))
        elif t == "morph" and self.tips is not None:
            from voice_service.morph import MorphParams  # type: ignore

            self.tips.base = MorphParams(**{k: v for k, v in msg.items() if k not in ("type", "seq", "at")})
        else:
            return t == "end"
        return True

    def run(self, ctx: JobContext) -> List[Output]:
        ctx.state = "voice-setup"
        engine, adapter, emb, _sr = _embedding(ctx)
        from voice_service.morph import TipTriggerHandler  # type: ignore
        from voice_service.sync import AVClock  # type: ignore

        self.tips = TipTriggerHandler()
        clock = AVClock(session_id=ctx.inputs.get("sessionId", ctx.job_id))
        digest, chunks = hashlib.sha256(), 0
        ctx.state = "streaming"
        while not ctx.end_requested.is_set():
            ctx.check()
            try:
                u = self.utterances.get(timeout=0.2)
            except queue.Empty:
                continue

            async def speak(text: str, pts: Optional[float]) -> int:
                n = 0
                clock.begin_utterance(pts)
                async for ch in adapter.stream(text[:2000], emb, morph=self.tips.current()):
                    if ctx.stop.is_set():
                        raise JobStopped(ctx.stop_reason or "stopped")
                    clock.stamp(ch)
                    digest.update(ch.pcm16)  # TODO: send {seq, pts_ms} + pcm to the session relay / voice WS
                    n += 1
                return n

            chunks += asyncio.run(speak(str(u.get("text", "")), u.get("pts_ms")))
        ctx.check()
        out = ctx.tmp.output_path("voice_summary.json")
        out.write_text(json.dumps({"engine": engine, "chunks": chunks, "audio_sha256": digest.hexdigest(), "end_pts_ms": int(clock.cursor_ms)}, sort_keys=True))
        return [file_output(out)]

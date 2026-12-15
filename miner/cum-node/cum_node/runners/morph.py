"""Morph runners.

morph.keyframe  keyframe tier: saved Forge form -> ComfyUI (SDXL + ControlNet [+ InstantID/ReActor for the
                owner's own consented likeness]) -> keyframe.png in the job dir.
morph.stream    keyframe at start, then a per-frame LivePortrait loop on the frame clock. switch_form
                controls regenerate the keyframe in the background and crossfade over transitionMs.
"""

from __future__ import annotations

import hashlib
import json
import threading
import time
from pathlib import Path
from typing import List, Optional

from ..context import JobContext, JobStopped
from ..receipt import Output, file_output
from .base import JobRunner
from .comfyui import ComfyUIClient, build_keyframe_graph, load_workflow, placeholder_png
from .frameclock import Crossfade, FrameClock


def form_from(payload: dict) -> dict:
    keys = ("formId", "version", "kind", "prompt", "negativePrompt", "morph", "pipeline", "likenessConsentId", "identityRef", "workflow")
    return {k: payload.get(k) for k in keys if k in payload}


def generate_keyframe(ctx: JobContext, form: dict, out_name: str, *, preview: bool = False, comfy: Optional[ComfyUIClient] = None) -> Path:
    ctx.check()
    refs: List[Path] = []
    if form.get("kind") == "likeness":
        if not ctx.job.get("consentRef"):
            raise PermissionError("likeness keyframe without consentRef")
        refs = ctx.fetch_media_prefix(f"{form['formId']}/")  # consented reference photos -> job tmp only
        if not refs:
            raise PermissionError("likeness form has no consented reference media on this job")
    out = ctx.tmp.output_path(out_name)
    comfy = comfy or ComfyUIClient(ctx.cfg.comfyui_url, client_id=ctx.client.identity.node_id)
    if comfy.available():
        graph = build_keyframe_graph(load_workflow(ctx.cfg.workflow_path), job=ctx.job, form=form, ref_paths=refs, out_dir=ctx.tmp.out, forge_url=ctx.cfg.forge_url, preview=preview)
        graph["90"]["inputs"]["filename"] = out_name
        pid = comfy.submit(graph)
        ctx.on_stop.append(lambda _c: comfy.interrupt())
        comfy.wait(pid, ctx.stop)
        if not out.exists():
            raise RuntimeError("ComfyUI finished but X3SaveToJobDir produced no keyframe (custom nodes installed?)")
    elif ctx.cfg.dev_mode:
        placeholder_png(out, seed=json.dumps(form, sort_keys=True))  # dev: no ComfyUI
    else:
        raise RuntimeError(f"ComfyUI not reachable at {ctx.cfg.comfyui_url}")
    ctx.check()
    return out


class MorphKeyframeRunner(JobRunner):
    kind = "morph.keyframe"

    def run(self, ctx: JobContext) -> List[Output]:
        ctx.state = "keyframe"
        kf = generate_keyframe(ctx, form_from(ctx.inputs), "keyframe.png")
        ctx.progress = 100
        return [file_output(kf)]


# ---- realtime tier --------------------------------------------------------------------------------
class LivePortraitDriver:
    """TODO(weights): load LivePortrait (KwaiVGI, appearance/motion extractors, warping + SPADE generator,
    stitching module) fp16 on CUDA; `prepare(keyframe)` caches source features; `step(driving_frame)`
    returns an RGB frame. Dev mode returns deterministic bytes so the loop, hooks and hashing run."""

    def __init__(self, dev: bool) -> None:
        self.dev = dev
        self.source_digest = b""

    def load(self) -> None:
        if not self.dev:
            raise NotImplementedError("LivePortrait weights not wired (runners/morph.py LivePortraitDriver)")

    def prepare(self, keyframe: Path) -> None:
        self.source_digest = hashlib.sha256(Path(keyframe).read_bytes()).digest()

    def step(self, driving: bytes) -> bytes:
        return hashlib.sha256(self.source_digest + driving).digest()


class FrameSource:
    """TODO: creator webcam ingest for the session (WebRTC/WHIP or WS relay from Forge). Dev: synthetic frames."""

    def __init__(self, session_id: str) -> None:
        self.session_id, self.n = session_id, 0

    def read(self) -> bytes:
        self.n += 1
        return f"{self.session_id}:{self.n}".encode()


class MorphStreamRunner(JobRunner):
    kind = "morph.stream"

    def __init__(self) -> None:
        self.events: List[dict] = []  # observable for tests/metrics: crossfades, switches
        self._pending: Optional[dict] = None  # {"form", "keyframe"} once regenerated
        self._lock = threading.Lock()
        self.on_crossfade = None  # optional hook(Crossfade)

    def run(self, ctx: JobContext) -> List[Output]:
        cfg = ctx.cfg
        form = form_from(ctx.inputs)
        ctx.state = "keyframe"
        keyframe = generate_keyframe(ctx, form, "keyframe_0.png")
        lp = LivePortraitDriver(dev=cfg.dev_mode)
        lp.load()
        lp.prepare(keyframe)
        prev_lp: Optional[LivePortraitDriver] = None
        source = FrameSource(ctx.inputs.get("sessionId", ctx.job_id))
        clock = FrameClock(fps=cfg.stream_fps)
        digest = hashlib.sha256()
        clock.hooks.append(lambda pts, frame: digest.update(frame))  # TODO: publish to session sink + voice A/V sync
        fade: Optional[Crossfade] = None
        ctx.state = "streaming"
        t_end = time.monotonic() + cfg.max_stream_s
        while not ctx.end_requested.is_set() and time.monotonic() < t_end:
            if not clock.wait_next(ctx.stop):
                raise JobStopped(ctx.stop_reason or "stopped")
            with self._lock:
                pending, self._pending = self._pending, None
            if pending:
                prev_lp, lp = lp, LivePortraitDriver(dev=cfg.dev_mode)
                lp.load()
                lp.prepare(pending["keyframe"])
                fade = Crossfade(form.get("formId"), pending["form"].get("formId"), clock.pts_ms, pending["transitionMs"])
                form = pending["form"]
                self.events.append({"type": "crossfade", "from": fade.from_form, "to": fade.to_form, "transitionMs": fade.duration_ms, "pts_ms": fade.start_pts_ms})
                if self.on_crossfade:
                    self.on_crossfade(fade)
            driving = source.read()
            frame = lp.step(driving)
            if fade and prev_lp and not fade.done(clock.pts_ms):
                a = fade.alpha(clock.pts_ms)  # TODO: real pixel blend old*(1-a) + new*a
                frame = hashlib.sha256(prev_lp.step(driving) + frame + str(round(a, 3)).encode()).digest()
            elif fade:
                fade, prev_lp = None, None
            clock.emit(frame)
            ctx.progress = clock.frame_no
        ctx.check()
        summary = ctx.tmp.output_path("stream_summary.json")
        summary.write_text(json.dumps({"frames": clock.frame_no, "last_pts_ms": int(clock.pts_ms), "frames_sha256": digest.hexdigest(), "final_form": form.get("formId"), "switches": len(self.events)}, sort_keys=True))
        return [file_output(summary)]

    def on_control(self, ctx: JobContext, msg: dict) -> bool:
        if msg.get("type") != "switch_form":
            return msg.get("type") == "end"
        new_form = form_from(msg)
        transition = int(msg.get("transitionMs", 400))
        self.events.append({"type": "switch_requested", "to": new_form.get("formId"), "transitionMs": transition})

        def regen() -> None:
            try:
                kf = generate_keyframe(ctx, new_form, f"keyframe_{len(self.events)}.png")
                with self._lock:
                    self._pending = {"form": new_form, "keyframe": kf, "transitionMs": transition}
            except JobStopped:
                pass
            except Exception as e:  # keep streaming the old form; report via events
                self.events.append({"type": "switch_failed", "to": new_form.get("formId"), "error": type(e).__name__})

        threading.Thread(target=regen, name=f"switch-{ctx.job_id}", daemon=True).start()
        return True

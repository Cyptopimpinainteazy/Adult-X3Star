"""Heartbeat loop (<= every 2 s). Forge re-checks every consent on the job on each beat.
continue=false (consent revoked, takedown, cancelled), a 'cancel' control, an auth error or
`grace` missed beats => ctx.request_stop() (cancel + wipe + ack). Other controls go to the runner
and are acked by seq."""

from __future__ import annotations

import threading

import httpx

from .context import JobContext
from .forge_client import ForgeError

FATAL_STATUS = {401, 403, 404, 410}


class Heartbeat(threading.Thread):
    def __init__(self, ctx: JobContext, runner, interval_s: float = 2.0, grace: int = 3) -> None:
        super().__init__(name=f"hb-{ctx.job_id}", daemon=True)
        self.ctx, self.runner = ctx, runner
        self.interval = min(2.0, interval_s)
        self.grace = grace
        self.beats = 0

    def run(self) -> None:
        ctx, misses = self.ctx, 0
        while not ctx.finished.is_set() and not ctx.stop.is_set():
            resp = None
            try:
                resp = ctx.client.heartbeat(ctx.job_id, ctx.state, ctx.progress, ctx.consent_token)
                misses = 0
                self.beats += 1
            except ForgeError as e:
                if e.status in FATAL_STATUS:
                    ctx.request_stop(f"forge_{e.code}")
                    return
                misses += 1
            except (httpx.HTTPError, OSError):
                misses += 1
            if misses >= self.grace:
                ctx.request_stop("heartbeat_lost")  # fail closed: no coordinator, no consent check
                return
            if resp is not None:
                if not resp.get("continue", False):
                    ctx.request_stop(resp.get("reason") or "stopped")
                    return
                for c in resp.get("controls", []):
                    self.handle(c)
                    if ctx.stop.is_set():
                        return
                if resp.get("intervalMs"):
                    self.interval = min(self.interval, resp["intervalMs"] / 1000.0)
            ctx.finished.wait(self.interval)

    def handle(self, c: dict) -> None:
        ctx, kind = self.ctx, c.get("type")
        if kind == "cancel":
            ctx.request_stop(c.get("reason") or "cancelled")
            return
        if kind == "end":
            ctx.end_requested.set()
        try:
            self.runner.on_control(ctx, c)
        except Exception:
            ctx.log.exception("control %s failed", kind)
        try:
            ctx.client.ack(ctx.job_id, "control", seq=c.get("seq"), reason=str(kind))
        except Exception:
            ctx.log.warning("control ack failed")

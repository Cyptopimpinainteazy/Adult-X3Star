"""The Cum Node worker loop: register -> advertise -> opt in -> pull -> run (with heartbeat) -> receipt."""

from __future__ import annotations

import logging
import threading
import time
from typing import Dict, List, Optional

from . import __version__
from .config import Config
from .context import JobContext, JobStopped
from .forge_client import ForgeClient, ForgeError
from .heartbeat import Heartbeat
from .identity import NodeIdentity
from .media import JobTmp, sweep
from .probe import Capabilities, meets
from .receipt import build_receipt, sign_receipt
from .runners import make_runner

VOICE_KINDS = {"voice.enroll", "voice.stream"}


class Worker:
    def __init__(self, cfg: Config, identity: NodeIdentity, client: ForgeClient, caps: Capabilities, log: Optional[logging.Logger] = None) -> None:
        self.cfg, self.identity, self.client, self.caps = cfg, identity, client, caps
        self.log = log or logging.getLogger("cum_node")
        self.shutdown = threading.Event()
        self.current: Optional[JobContext] = None
        self.last_runner = None
        self.queues: List[str] = []

    # ---- lifecycle ---------------------------------------------------------------------------
    def startup(self) -> Dict:
        swept = sweep(self.cfg.jobs_dir)
        if swept:
            self.log.info("startup sweep removed %d leftover job dir(s)", swept)
        reg = self.client.register(self.cfg.label)
        self.client.advertise(self.caps.to_api(self.cfg.runners, __version__))
        self.queues = self.cfg.active_queues
        adult = any(q.startswith("adult.") for q in self.queues)
        self.client.set_queues(self.queues, adult, self.cfg.adult_terms_version if adult else "")
        if not self.queues:
            self.log.info("no queues enabled (adult.* needs adult_opt_in=true + terms_version); node idles")
        return reg

    def stop(self, reason: str = "shutdown") -> None:
        self.shutdown.set()
        if self.current is not None:
            self.current.request_stop(reason)

    def run_forever(self) -> None:
        while not self.shutdown.is_set():
            if not self.run_once():
                self.shutdown.wait(self.cfg.poll_interval_s)

    def run_once(self) -> Optional[str]:
        """Pull at most one job across the enabled queues and execute it. Returns the outcome or None."""
        for q in self.queues:
            try:
                resp = self.client.pull(q)
            except ForgeError as e:
                self.log.warning("pull %s failed: %s", q, e)
                continue
            if resp and resp.get("job"):
                return self.execute(resp["job"], resp.get("heartbeatIntervalMs"))
        return None

    # ---- one job ------------------------------------------------------------------------------
    def precheck(self, job: dict) -> List[str]:
        problems = []
        if job["kind"] not in self.cfg.runners:
            problems.append(f"runner {job['kind']} disabled")
        if not meets(self.caps, job.get("gpu") or {}):
            problems.append("gpu_requirements_not_met")
        inputs = job.get("inputs") or {}
        needs_consent = job["kind"] in VOICE_KINDS or inputs.get("kind") == "likeness" or bool(inputs.get("media"))
        if needs_consent and not job.get("consentRef"):
            problems.append("missing_consent_ref")
        if job["queue"] not in self.queues:
            problems.append("queue_not_enabled")
        return problems

    def execute(self, job: dict, hb_interval_ms: Optional[int] = None) -> str:
        problems = self.precheck(job)
        if problems:
            self.log.warning("releasing job %s: %s", job["jobId"], ", ".join(problems))
            try:
                self.client.release(job["jobId"], ";".join(problems))
            except ForgeError:
                pass
            return "released"
        runner = make_runner(job["kind"])
        self.last_runner = runner
        tmp = JobTmp(self.cfg.jobs_dir, job["jobId"])
        ctx = JobContext(job=job, tmp=tmp, client=self.client, cfg=self.cfg, caps=self.caps, log=self.log)
        ctx.on_stop.append(runner.cancel)
        self.current = ctx
        interval = min(self.cfg.heartbeat_interval_s, (hb_interval_ms or 2000) / 1000.0)
        hb = Heartbeat(ctx, runner, interval_s=interval, grace=self.cfg.heartbeat_grace_beats)
        hb.start()
        started = int(time.time() * 1000)
        outcome = "failed"
        try:
            outputs = runner.run(ctx)
            ctx.check()
            receipt = build_receipt(job=job, node_id=self.identity.node_id, outputs=outputs, started_ms=started, finished_ms=int(time.time() * 1000), runner=type(runner).__name__, runner_version=runner.version, gpu_name=self.caps.gpu.name if self.caps.gpu else None, dev_mode=self.caps.dev)
            ctx.finished.set()  # stop heartbeats before the job leaves 'running'
            self.client.submit_result(job["jobId"], receipt["resultHash"], receipt, sign_receipt(self.identity, receipt))
            outcome = "submitted"
        except JobStopped:
            outcome = "stopped"
        except Exception as e:
            if ctx.stop.is_set():
                outcome = "stopped"
            else:
                self.log.error("job %s failed: %s", job["jobId"], type(e).__name__)
                outcome = self._submit_error(job, started, f"{type(e).__name__}: {str(e)[:160]}")
        finally:
            ctx.finished.set()
            hb.join(timeout=5)
            tmp.wipe()
            if ctx.stop.is_set() and not ctx.acked:
                try:
                    self.client.ack(job["jobId"], "stopped", reason=ctx.stop_reason or "stopped", wiped=tmp.wiped)
                except ForgeError:
                    pass
            self.current = None
        self.log.info("job %s %s", job["jobId"], outcome)
        return outcome

    def _submit_error(self, job: dict, started: int, err: str) -> str:
        receipt = build_receipt(job=job, node_id=self.identity.node_id, outputs=[], started_ms=started, finished_ms=int(time.time() * 1000), runner="error", runner_version=__version__, gpu_name=self.caps.gpu.name if self.caps.gpu else None, dev_mode=self.caps.dev, error=err)
        try:
            self.client.submit_result(job["jobId"], receipt["resultHash"], receipt, sign_receipt(self.identity, receipt), error=err)
        except ForgeError:
            pass
        return "failed"

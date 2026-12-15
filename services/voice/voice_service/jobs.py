"""Miner job contract for the voice queue (adult.voice.v1) + worker loop skeleton.

Mirrors backend/forge/schemas/miner-job.schema.json. A Cum Node miner that opted in to adult
queues runs this worker in a SEPARATE container from marketplace compute jobs:

    docker run --gpus all -e FORGE_URL=... -e FORGE_INTERNAL_TOKEN=... x3star/voice-worker

Rules the worker enforces (fail closed):
  1. Refuse jobs whose GPU requirements the local card can't meet.
  2. Refuse jobs without a consentRef when they touch a voice (voice.enroll / voice.stream).
  3. Heartbeat to Forge at least every 2 s; stop immediately on continue=false (revocation/takedown).
  4. Never persist reference audio, embeddings, or output audio after the job ends.
"""

from __future__ import annotations

import asyncio
import shutil
import subprocess
from typing import Any, Dict, List, Literal, Optional

import httpx
from pydantic import BaseModel

QUEUE = "adult.voice.v1"


class GpuRequirements(BaseModel):
    min_vram_gb: float
    min_compute_capability: str
    cuda: str
    est_runtime_s: Optional[float] = None


class ConsentRef(BaseModel):
    consentId: str
    kind: Literal["likeness", "voice"]
    token: str
    expiresAt: int


class MinerJob(BaseModel):
    jobId: str
    queue: Literal["adult.morph.v1", "adult.voice.v1", "adult.forge-preview.v1"]
    kind: Literal["forge.preview", "morph.stream", "voice.enroll", "voice.stream"]
    gpu: GpuRequirements
    consentRef: Optional[ConsentRef] = None
    inputs: Dict[str, Any]
    status: str = "queued"
    deadline: int
    createdAt: Optional[int] = None
    cancelReason: Optional[str] = None

    def requires_voice_consent(self) -> bool:
        return self.kind in ("voice.enroll", "voice.stream")


class LocalGpu(BaseModel):
    name: str = "unknown"
    vram_gb: float = 0.0
    compute_capability: str = "0.0"


def detect_gpu() -> Optional[LocalGpu]:
    """Best-effort nvidia-smi probe. Returns None when no NVIDIA GPU is visible."""
    if not shutil.which("nvidia-smi"):
        return None
    try:
        out = subprocess.run(["nvidia-smi", "--query-gpu=name,memory.total,compute_cap", "--format=csv,noheader,nounits"], capture_output=True, text=True, timeout=5).stdout
        name, mem, cap = [x.strip() for x in out.splitlines()[0].split(",")]
        return LocalGpu(name=name, vram_gb=float(mem) / 1024, compute_capability=cap)
    except Exception:
        return None


def gpu_satisfies(gpu: Optional[LocalGpu], req: GpuRequirements) -> bool:
    if req.min_vram_gb <= 0:
        return True
    if gpu is None:
        return False
    cc = tuple(int(x) for x in gpu.compute_capability.split("."))
    need = tuple(int(x) for x in req.min_compute_capability.split("."))
    return gpu.vram_gb >= req.min_vram_gb and cc >= need


def validate_job(job: MinerJob, gpu: Optional[LocalGpu]) -> List[str]:
    problems = []
    if job.queue != QUEUE:
        problems.append(f"wrong queue {job.queue}")
    if job.requires_voice_consent() and (job.consentRef is None or job.consentRef.kind != "voice"):
        problems.append("missing voice consentRef")
    if not gpu_satisfies(gpu, job.gpu):
        problems.append("gpu requirements not met")
    return problems


async def run_worker(forge_url: str, internal_token: str, miner_id: str, *, once: bool = False) -> None:  # pragma: no cover - needs live Forge + GPU
    headers = {"X-Forge-Internal-Token": internal_token}
    gpu = detect_gpu()
    async with httpx.AsyncClient(base_url=forge_url.rstrip("/"), headers=headers, timeout=10) as c:
        while True:
            r = await c.get("/internal/miner/jobs/pull", params={"queue": QUEUE, "minerId": miner_id})
            if r.status_code == 204:
                if once:
                    return
                await asyncio.sleep(1.0)
                continue
            job = MinerJob(**r.json()["job"])
            problems = validate_job(job, gpu)
            if problems:
                await c.post(f"/internal/miner/jobs/{job.jobId}/complete", json={"error": "; ".join(problems)})
                continue
            stop = asyncio.Event()

            async def heartbeat() -> None:
                while not stop.is_set():
                    hb = (await c.post(f"/internal/miner/jobs/{job.jobId}/heartbeat")).json()
                    if not hb.get("continue"):
                        stop.set()  # revoked / cancelled: tear down immediately
                        return
                    for ctl in hb.get("controls", []):
                        pass  # TODO: apply control messages (tip morphs, end)
                    await asyncio.sleep(2.0)

            hb_task = asyncio.create_task(heartbeat())
            try:
                # TODO: execute job.kind: voice.enroll -> adapter.clone_embedding; voice.stream -> serve
                # services/voice WebSocket for job.inputs["sessionId"] until stop is set.
                await stop.wait()
            finally:
                stop.set()
                hb_task.cancel()
                await c.post(f"/internal/miner/jobs/{job.jobId}/complete", json={})
            if once:
                return

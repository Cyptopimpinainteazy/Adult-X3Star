"""Capability probe: nvidia-smi, then torch, then CPU/dev fallback."""

from __future__ import annotations

import platform
import re
import shutil
import subprocess
from dataclasses import asdict, dataclass
from typing import Optional


@dataclass
class GpuInfo:
    name: str
    vram_gb: float
    compute_capability: str
    cuda: Optional[str] = None
    driver: Optional[str] = None
    count: int = 1
    source: str = "nvidia-smi"


@dataclass
class Capabilities:
    gpu: Optional[GpuInfo]
    cpu: str
    dev: bool

    def to_api(self, runners, version: str) -> dict:
        g = None
        if self.gpu:
            # strings/ints only (no floats) where it feeds receipts; vram is advisory here
            g = {"name": self.gpu.name, "vram_gb": round(self.gpu.vram_gb, 1), "compute_capability": self.gpu.compute_capability, "cuda": self.gpu.cuda, "count": self.gpu.count}
        return {"gpu": g, "dev": self.dev, "runners": list(runners), "software": {"cpu": self.cpu}, "version": version}


def parse_nvidia_smi(query_csv: str, header: str = "") -> Optional[GpuInfo]:
    lines = [ln for ln in query_csv.strip().splitlines() if ln.strip()]
    if not lines:
        return None
    name, mem_mib, cap, driver = [x.strip() for x in lines[0].split(",")[:4]]
    m = re.search(r"CUDA Version:\s*([\d.]+)", header)
    return GpuInfo(name=name, vram_gb=float(mem_mib) / 1024.0, compute_capability=cap, cuda=m.group(1) if m else None, driver=driver, count=len(lines))


def probe_nvidia_smi(runner=subprocess.run) -> Optional[GpuInfo]:
    if not shutil.which("nvidia-smi"):
        return None
    try:
        q = runner(["nvidia-smi", "--query-gpu=name,memory.total,compute_cap,driver_version", "--format=csv,noheader,nounits"], capture_output=True, text=True, timeout=10)
        h = runner(["nvidia-smi"], capture_output=True, text=True, timeout=10)
        return parse_nvidia_smi(q.stdout, h.stdout)
    except Exception:
        return None


def probe_torch() -> Optional[GpuInfo]:
    try:
        import torch  # type: ignore
    except Exception:
        return None
    try:
        if not torch.cuda.is_available():
            return None
        p = torch.cuda.get_device_properties(0)
        return GpuInfo(name=p.name, vram_gb=p.total_memory / 1024**3, compute_capability=f"{p.major}.{p.minor}", cuda=torch.version.cuda, count=torch.cuda.device_count(), source="torch")
    except Exception:
        return None


def probe(dev_mode: bool = False) -> Capabilities:
    gpu = probe_nvidia_smi() or probe_torch()
    return Capabilities(gpu=gpu, cpu=f"{platform.machine()} {platform.processor() or ''}".strip(), dev=dev_mode)


def meets(caps: Capabilities, req: dict) -> bool:
    """Local GPU gate. Dev nodes pass only in dev mode (and Forge honours that only with FORGE_DEV_STUBS=1)."""
    if caps.dev:
        return True
    g = caps.gpu
    if g is None:
        return float(req.get("min_vram_gb", 0)) <= 0
    have = tuple(int(x) for x in g.compute_capability.split("."))
    need = tuple(int(x) for x in str(req.get("min_compute_capability", "0.0")).split("."))
    return g.vram_gb + 1e-6 >= float(req.get("min_vram_gb", 0)) and have >= need


def describe(caps: Capabilities) -> dict:
    return {"gpu": asdict(caps.gpu) if caps.gpu else None, "cpu": caps.cpu, "dev": caps.dev}

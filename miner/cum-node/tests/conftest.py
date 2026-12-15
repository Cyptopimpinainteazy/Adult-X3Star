import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from cum_node.config import Config  # noqa: E402
from cum_node.forge_client import ForgeClient  # noqa: E402
from cum_node.identity import NodeIdentity  # noqa: E402
from cum_node.probe import Capabilities, GpuInfo  # noqa: E402

from .fake_forge import FakeForge  # noqa: E402

TERMS = "adult-node-operator/2026-11"


@pytest.fixture()
def forge():
    with FakeForge() as f:
        yield f


def make_cfg(tmp_path, forge_url, **kw) -> Config:
    cfg = Config(forge_url=forge_url, enroll_token="enroll", key_path=tmp_path / "key.pem", work_dir=tmp_path / "work", adult_opt_in=True, adult_terms_version=TERMS, comfyui_url="http://127.0.0.1:9", heartbeat_interval_s=0.2, stream_fps=50, poll_interval_s=0.05, dev_mode=True, voice_engine="dev_tone")
    for k, v in kw.items():
        setattr(cfg, k, v)
    return cfg


@pytest.fixture()
def make_worker(tmp_path, forge):
    from cum_node.worker import Worker

    def _make(caps=None, **kw):
        cfg = make_cfg(tmp_path, forge.url, **kw)
        ident = NodeIdentity.load_or_create(cfg.key_path)
        client = ForgeClient(cfg.forge_url, ident, enroll_token=cfg.enroll_token)
        caps = caps or Capabilities(gpu=None, cpu="test", dev=cfg.dev_mode)
        w = Worker(cfg, ident, client, caps)
        w.startup()
        return w

    return _make


def gpu_caps(vram: float, cc: str = "8.9") -> Capabilities:
    return Capabilities(gpu=GpuInfo(name="RTX test", vram_gb=vram, compute_capability=cc), cpu="test", dev=False)

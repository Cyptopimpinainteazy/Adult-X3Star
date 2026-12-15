"""Config: TOML file + environment overrides (env wins). Adult queues are OFF unless explicitly enabled."""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path
from typing import List, Optional

try:  # Python 3.11+
    import tomllib
except ModuleNotFoundError:  # pragma: no cover
    import tomli as tomllib  # type: ignore

ADULT_QUEUES = ["adult.forge-preview.v1", "adult.morph.v1", "adult.voice.v1"]
ALL_RUNNERS = ["forge.preview", "morph.keyframe", "morph.stream", "voice.enroll", "voice.stream"]
REPO_ROOT = Path(__file__).resolve().parents[3]


def _bool(v: Optional[str], default: bool) -> bool:
    if v is None or v == "":
        return default
    return v.strip().lower() in {"1", "true", "yes", "on"}


def _list(v: Optional[str], default: List[str]) -> List[str]:
    if v is None or v.strip() == "":
        return list(default)
    return [x.strip() for x in v.split(",") if x.strip()]


@dataclass
class Config:
    forge_url: str = "http://127.0.0.1:3010"
    enroll_token: str = ""
    key_path: Path = Path("~/.cum-node/node_ed25519.pem").expanduser()
    work_dir: Path = Path("~/.cum-node/work").expanduser()
    label: str = "cum-node"
    poll_interval_s: float = 1.0
    heartbeat_interval_s: float = 2.0  # never more than 2 s; Forge may ask for less
    heartbeat_grace_beats: int = 3  # fail closed after this many missed heartbeats
    # Adult queues: separate, explicit operator opt-in. Off by default.
    adult_opt_in: bool = False
    adult_terms_version: str = ""
    queues: List[str] = field(default_factory=lambda: list(ADULT_QUEUES))
    runners: List[str] = field(default_factory=lambda: list(ALL_RUNNERS))
    comfyui_url: str = "http://127.0.0.1:8188"
    workflow_path: Path = REPO_ROOT / "docs/architecture/comfyui/x3star-realtime-morph.workflow.json"
    voice_service_path: Path = REPO_ROOT / "services/voice"
    voice_engine: str = "xtts_v2"
    stream_fps: int = 25
    max_stream_s: int = 4 * 3600
    # Dev mode: CPU-only node, fake GPU gate (honoured by Forge only when FORGE_DEV_STUBS=1),
    # dev_tone voice engine, placeholder keyframes when ComfyUI is unreachable.
    dev_mode: bool = False

    @property
    def jobs_dir(self) -> Path:
        return self.work_dir / "jobs"

    @property
    def active_queues(self) -> List[str]:
        """Queues the node will actually pull. Adult queues only with explicit opt-in + terms version."""
        if not (self.adult_opt_in and self.adult_terms_version):
            return [q for q in self.queues if not q.startswith("adult.")]
        return list(self.queues)


def load_config(path: Optional[str] = None, env: Optional[dict] = None) -> Config:
    env = dict(os.environ if env is None else env)
    cfg = Config()
    explicit_engine = False
    path = path or env.get("CUM_NODE_CONFIG")
    if path:
        with open(path, "rb") as f:
            t = tomllib.load(f)
        forge, node, adult, runners, dev = (t.get(k, {}) for k in ("forge", "node", "adult", "runners", "dev"))
        cfg.forge_url = forge.get("url", cfg.forge_url)
        cfg.enroll_token = forge.get("enroll_token", cfg.enroll_token)
        cfg.key_path = Path(node.get("key_path", cfg.key_path)).expanduser()
        cfg.work_dir = Path(node.get("work_dir", cfg.work_dir)).expanduser()
        cfg.label = node.get("label", cfg.label)
        cfg.poll_interval_s = float(node.get("poll_interval_s", cfg.poll_interval_s))
        cfg.adult_opt_in = bool(adult.get("opt_in", cfg.adult_opt_in))
        cfg.adult_terms_version = adult.get("terms_version", cfg.adult_terms_version)
        cfg.queues = list(adult.get("queues", cfg.queues))
        cfg.runners = list(runners.get("enabled", cfg.runners))
        cfg.comfyui_url = runners.get("comfyui_url", cfg.comfyui_url)
        cfg.workflow_path = Path(runners.get("workflow_path", cfg.workflow_path))
        cfg.voice_service_path = Path(runners.get("voice_service_path", cfg.voice_service_path))
        cfg.voice_engine = runners.get("voice_engine", cfg.voice_engine)
        explicit_engine = "voice_engine" in runners
        cfg.stream_fps = int(runners.get("stream_fps", cfg.stream_fps))
        cfg.dev_mode = bool(dev.get("dev_mode", cfg.dev_mode))

    e = env.get
    cfg.forge_url = e("CUM_NODE_FORGE_URL", cfg.forge_url)
    cfg.enroll_token = e("CUM_NODE_ENROLL_TOKEN", cfg.enroll_token)
    if e("CUM_NODE_KEY_PATH"):
        cfg.key_path = Path(e("CUM_NODE_KEY_PATH")).expanduser()
    if e("CUM_NODE_WORK_DIR"):
        cfg.work_dir = Path(e("CUM_NODE_WORK_DIR")).expanduser()
    cfg.label = e("CUM_NODE_LABEL", cfg.label)
    cfg.adult_opt_in = _bool(e("CUM_NODE_ADULT_OPT_IN"), cfg.adult_opt_in)
    cfg.adult_terms_version = e("CUM_NODE_ADULT_TERMS_VERSION", cfg.adult_terms_version)
    cfg.queues = _list(e("CUM_NODE_QUEUES"), cfg.queues)
    cfg.runners = _list(e("CUM_NODE_RUNNERS"), cfg.runners)
    cfg.comfyui_url = e("CUM_NODE_COMFYUI_URL", cfg.comfyui_url)
    if e("CUM_NODE_WORKFLOW_PATH"):
        cfg.workflow_path = Path(e("CUM_NODE_WORKFLOW_PATH"))
    if e("CUM_NODE_VOICE_SERVICE_PATH"):
        cfg.voice_service_path = Path(e("CUM_NODE_VOICE_SERVICE_PATH"))
    cfg.voice_engine = e("CUM_NODE_VOICE_ENGINE", cfg.voice_engine)
    cfg.dev_mode = _bool(e("CUM_NODE_DEV_MODE"), cfg.dev_mode)
    if cfg.dev_mode and "CUM_NODE_VOICE_ENGINE" not in env and not explicit_engine:
        cfg.voice_engine = "dev_tone"
    cfg.heartbeat_interval_s = min(cfg.heartbeat_interval_s, 2.0)
    unknown = [r for r in cfg.runners if r not in ALL_RUNNERS]
    if unknown:
        raise ValueError(f"unknown runners: {unknown}")
    return cfg

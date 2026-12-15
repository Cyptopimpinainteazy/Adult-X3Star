"""Environment config. Mirrors backend/forge/.env.example naming."""

from __future__ import annotations

import os
from dataclasses import dataclass, field


def _bool(v: str | None, default: bool = False) -> bool:
    if v is None or v == "":
        return default
    return v.strip().lower() in {"1", "true", "yes", "on"}


@dataclass(frozen=True)
class Settings:
    enabled: bool = field(default_factory=lambda: _bool(os.getenv("FORGE_ADULT_ENABLED")))
    host: str = field(default_factory=lambda: os.getenv("VOICE_HOST", "127.0.0.1"))
    port: int = field(default_factory=lambda: int(os.getenv("VOICE_PORT", "8090")))
    forge_url: str = field(default_factory=lambda: os.getenv("FORGE_URL", "http://127.0.0.1:3010/api/forge"))
    internal_token: str = field(default_factory=lambda: os.getenv("FORGE_INTERNAL_TOKEN", ""))
    default_engine: str = field(default_factory=lambda: os.getenv("VOICE_ENGINE", "xtts_v2"))
    model_dir: str = field(default_factory=lambda: os.getenv("VOICE_MODEL_DIR", "./models"))
    device: str = field(default_factory=lambda: os.getenv("VOICE_DEVICE", "cuda"))
    sample_rate: int = 24000  # XTTS-v2 native output rate
    chunk_ms: int = 200  # target streaming chunk size
    min_ref_seconds: float = 3.0
    max_ref_seconds: float = 30.0
    # Re-check consent with Forge at most this often per live session (seconds).
    consent_recheck_s: float = 2.0


def get_settings() -> Settings:
    return Settings()

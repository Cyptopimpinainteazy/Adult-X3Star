"""Model adapter interface. Every TTS/cloning engine implements exactly this."""

from __future__ import annotations

import abc
from dataclasses import dataclass, field
from typing import AsyncIterator, Optional

from ..morph import MorphParams


@dataclass
class SpeakerEmbedding:
    """Engine-specific conditioning derived from the ~6 s reference clip.

    Raw clip audio is NOT kept here. `payload` holds the engine latents
    (XTTS: gpt_cond_latent + speaker_embedding; Fish: reference VQ tokens).
    Lives only in the service's memory / encrypted store, keyed by consent.
    """

    engine: str
    consent_id: str
    wallet: str
    clip_sha256: str
    payload: object = None
    meta: dict = field(default_factory=dict)


@dataclass
class AudioChunk:
    """One streamed chunk. pcm16 mono little-endian at `sample_rate`."""

    seq: int
    pcm16: bytes
    sample_rate: int
    duration_ms: float
    # Filled by sync.AVClock: presentation timestamp on the shared session clock.
    pts_ms: Optional[float] = None
    is_final: bool = False


class VoiceAdapter(abc.ABC):
    name: str = "base"
    sample_rate: int = 24000
    # Consumer-GPU requirements advertised in the miner job contract.
    min_vram_gb: float = 6.0
    min_compute_capability: str = "7.5"

    @abc.abstractmethod
    def load(self, model_dir: str, device: str = "cuda") -> None:
        """Load weights onto the device. Called once per worker process."""

    @abc.abstractmethod
    def clone_embedding(self, clip_pcm: bytes, clip_sample_rate: int, *, consent_id: str, wallet: str, clip_sha256: str, language: str = "en") -> SpeakerEmbedding:
        """Derive speaker conditioning from a ~6 s reference clip of the consenting speaker."""

    @abc.abstractmethod
    def stream(self, text: str, embedding: SpeakerEmbedding, *, language: str = "en", morph: Optional[MorphParams] = None) -> AsyncIterator[AudioChunk]:
        """Yield AudioChunks as soon as they are synthesized (first chunk target < 300 ms)."""

    @property
    def loaded(self) -> bool:
        return getattr(self, "_loaded", False)

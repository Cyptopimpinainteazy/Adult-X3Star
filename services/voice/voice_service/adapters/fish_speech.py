"""Fish Speech adapter (alternative engine; open weights, zero-shot cloning from ~5-10 s, 4-8 GB VRAM).

Install: pip install "x3star-voice[fish]"  (or run the fish-speech API server and call it over HTTP)
Model:   fishaudio/fish-speech-1.5 (check the current release + license terms before production)
"""

from __future__ import annotations

from typing import AsyncIterator, Optional

from ..morph import MorphParams
from .base import AudioChunk, SpeakerEmbedding, VoiceAdapter


class FishSpeechAdapter(VoiceAdapter):
    name = "fish_speech"
    sample_rate = 44100
    min_vram_gb = 6.0
    min_compute_capability = "7.5"

    def __init__(self) -> None:
        self._llama = None
        self._decoder = None
        self._loaded = False

    def load(self, model_dir: str, device: str = "cuda") -> None:
        # TODO(weights): load the text2semantic (LLaMA) checkpoint + firefly-gan VQ decoder from
        # f"{model_dir}/fish-speech-1.5", compile with torch.compile for streaming latency.
        raise NotImplementedError("Fish Speech weights not wired yet (see TODO in adapters/fish_speech.py)")

    def clone_embedding(self, clip_pcm: bytes, clip_sample_rate: int, *, consent_id: str, wallet: str, clip_sha256: str, language: str = "en") -> SpeakerEmbedding:
        # TODO: encode the reference clip with the VQ-GAN encoder -> prompt tokens; keep tokens + transcript as payload.
        raise NotImplementedError("Fish Speech clone_embedding")

    async def stream(self, text: str, embedding: SpeakerEmbedding, *, language: str = "en", morph: Optional[MorphParams] = None) -> AsyncIterator[AudioChunk]:
        # TODO: generate semantic tokens incrementally, decode every N tokens to PCM, apply_morph, yield AudioChunk.
        raise NotImplementedError("Fish Speech stream")
        yield  # pragma: no cover

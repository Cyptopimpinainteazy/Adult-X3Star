"""Deterministic test-tone adapter. Lets the API, WebSocket framing, morphs and A/V timestamps be
exercised without a GPU. Only registered when VOICE_ENGINE=dev_tone or in tests."""

from __future__ import annotations

import hashlib
from typing import AsyncIterator, Optional

import numpy as np

from ..morph import MorphParams, apply_morph
from .base import AudioChunk, SpeakerEmbedding, VoiceAdapter


class DevToneAdapter(VoiceAdapter):
    name = "dev_tone"
    sample_rate = 24000
    min_vram_gb = 0.0

    def load(self, model_dir: str, device: str = "cpu") -> None:
        self._loaded = True

    def clone_embedding(self, clip_pcm: bytes, clip_sample_rate: int, *, consent_id: str, wallet: str, clip_sha256: str, language: str = "en") -> SpeakerEmbedding:
        f0 = 110 + int(hashlib.sha256(clip_pcm).hexdigest()[:4], 16) % 120  # fake "voice" = base pitch
        return SpeakerEmbedding(engine=self.name, consent_id=consent_id, wallet=wallet, clip_sha256=clip_sha256, payload={"f0": f0})

    async def stream(self, text: str, embedding: SpeakerEmbedding, *, language: str = "en", morph: Optional[MorphParams] = None) -> AsyncIterator[AudioChunk]:
        words = max(1, len(text.split()))
        n_chunks = min(10, words)
        samples = int(self.sample_rate * 0.2)
        f0 = float(embedding.payload["f0"])
        for seq in range(n_chunks):
            t = (np.arange(samples) + seq * samples) / self.sample_rate
            wav = 0.2 * np.sin(2 * np.pi * f0 * t)
            pcm = (wav * 32767).astype("<i2").tobytes()
            pcm = apply_morph(pcm, self.sample_rate, morph)
            yield AudioChunk(seq=seq, pcm16=pcm, sample_rate=self.sample_rate, duration_ms=len(pcm) / 2 / self.sample_rate * 1000, is_final=seq == n_chunks - 1)

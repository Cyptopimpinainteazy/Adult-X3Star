"""XTTS-v2 adapter (Coqui, open weights; runs on 6-8 GB consumer GPUs, streaming ~150-250 ms first chunk on a 3060+).

Install: pip install "x3star-voice[xtts]"  (coqui-tts fork, maintained by idiap)
Model:   tts_models/multilingual/multi-dataset/xtts_v2
License: Coqui Public Model License (non-commercial) -- confirm a commercial license before production
         or use the Fish Speech adapter / another permissively licensed model.
"""

from __future__ import annotations

from typing import AsyncIterator, Optional

from ..morph import MorphParams, apply_morph
from .base import AudioChunk, SpeakerEmbedding, VoiceAdapter


class XTTSv2Adapter(VoiceAdapter):
    name = "xtts_v2"
    sample_rate = 24000
    min_vram_gb = 6.0
    min_compute_capability = "7.5"

    def __init__(self) -> None:
        self._model = None
        self._loaded = False

    def load(self, model_dir: str, device: str = "cuda") -> None:
        # TODO(weights):
        #   from TTS.tts.configs.xtts_config import XttsConfig
        #   from TTS.tts.models.xtts import Xtts
        #   cfg = XttsConfig(); cfg.load_json(f"{model_dir}/xtts_v2/config.json")
        #   self._model = Xtts.init_from_config(cfg)
        #   self._model.load_checkpoint(cfg, checkpoint_dir=f"{model_dir}/xtts_v2", use_deepspeed=False)
        #   self._model.to(device)
        raise NotImplementedError("XTTS-v2 weights not wired yet (see TODO in adapters/xtts.py)")

    def clone_embedding(self, clip_pcm: bytes, clip_sample_rate: int, *, consent_id: str, wallet: str, clip_sha256: str, language: str = "en") -> SpeakerEmbedding:
        # TODO: write clip to a tmpfs path (never disk-persisted), then
        #   gpt_cond_latent, speaker_embedding = self._model.get_conditioning_latents(audio_path=[path], gpt_cond_len=6)
        #   payload = {"gpt_cond_latent": gpt_cond_latent, "speaker_embedding": speaker_embedding}
        raise NotImplementedError("XTTS-v2 clone_embedding")

    async def stream(self, text: str, embedding: SpeakerEmbedding, *, language: str = "en", morph: Optional[MorphParams] = None) -> AsyncIterator[AudioChunk]:
        # TODO:
        #   chunks = self._model.inference_stream(text, language, embedding.payload["gpt_cond_latent"],
        #                                         embedding.payload["speaker_embedding"], stream_chunk_size=20,
        #                                         temperature=0.7, enable_text_splitting=True)
        #   for seq, wav in enumerate(chunks):
        #       pcm = (wav.clamp(-1, 1).cpu().numpy() * 32767).astype("int16").tobytes()
        #       pcm = apply_morph(pcm, self.sample_rate, morph)
        #       yield AudioChunk(seq, pcm, self.sample_rate, len(pcm) / 2 / self.sample_rate * 1000)
        raise NotImplementedError("XTTS-v2 stream")
        yield  # pragma: no cover  (makes this an async generator)


__all__ = ["XTTSv2Adapter", "apply_morph"]

"""Voice morph params + tip-triggered morphs.

MorphParams are applied post-synthesis on each PCM chunk (cheap, streaming-safe). Accent is
passed to the engine as a conditioning hint (language / style reference) because it cannot be
done as DSP. TODO(prod): formant-preserving pitch shift (WORLD vocoder or rubberband) instead
of the naive resample below.
"""

from __future__ import annotations

import time
from dataclasses import dataclass, field
from typing import Dict, List, Literal, Optional

import numpy as np
from pydantic import BaseModel, Field

Accent = Literal["none", "british", "american_south", "australian", "french", "italian", "russian", "spanish"]


class MorphParams(BaseModel):
    pitch_semitones: float = Field(0.0, ge=-12, le=12)
    accent: Accent = "none"
    intensity: float = Field(0.5, ge=0.0, le=1.0, description="0 = soft/whisper, 1 = loud/intense")
    rate: float = Field(1.0, ge=0.5, le=2.0, description="speaking-rate hint for the engine")

    def merged(self, overlay: "MorphParams") -> "MorphParams":
        base = self.model_dump()
        for k, v in overlay.model_dump(exclude_defaults=True).items():
            base[k] = v
        return MorphParams(**base)


def apply_morph(pcm16: bytes, sample_rate: int, morph: Optional[MorphParams]) -> bytes:
    """Apply pitch + intensity to one mono pcm16 chunk."""
    if morph is None or (morph.pitch_semitones == 0 and morph.intensity == 0.5):
        return pcm16
    x = np.frombuffer(pcm16, dtype="<i2").astype(np.float32) / 32768.0
    if morph.pitch_semitones:
        ratio = 2 ** (morph.pitch_semitones / 12.0)
        idx = np.arange(0, len(x), ratio)
        x = np.interp(idx, np.arange(len(x)), x).astype(np.float32)  # naive: also changes duration
    gain = 0.4 + 1.2 * morph.intensity
    x = np.tanh(x * gain * 1.5) / np.tanh(1.5)  # soft clip
    return (np.clip(x, -1, 1) * 32767).astype("<i2").tobytes()


class TipEvent(BaseModel):
    session_id: str
    amount: float = Field(..., gt=0, description="tip amount in tokens")
    preset: Optional[str] = None
    tipper: Optional[str] = None


@dataclass
class TipRule:
    preset: str
    min_amount: float
    morph: MorphParams
    duration_s: float


DEFAULT_TIP_RULES: List[TipRule] = [
    TipRule("chipmunk", 10, MorphParams(pitch_semitones=7), 10),
    TipRule("deep", 10, MorphParams(pitch_semitones=-5), 10),
    TipRule("whisper", 15, MorphParams(intensity=0.15), 15),
    TipRule("intense", 25, MorphParams(intensity=1.0, rate=1.15), 15),
    TipRule("british", 50, MorphParams(accent="british"), 30),
    TipRule("french", 50, MorphParams(accent="french"), 30),
]


@dataclass
class ActiveMorph:
    preset: str
    morph: MorphParams
    expires_at: float


@dataclass
class TipTriggerHandler:
    """Turns tips into time-boxed morph overlays on top of the creator's base morph.
    The creator controls which presets are enabled and the base morph."""

    base: MorphParams = field(default_factory=MorphParams)
    rules: List[TipRule] = field(default_factory=lambda: list(DEFAULT_TIP_RULES))
    enabled_presets: Optional[set] = None  # None = all
    max_stack: int = 3
    _active: List[ActiveMorph] = field(default_factory=list)
    clock: callable = time.monotonic

    def on_tip(self, ev: TipEvent) -> Optional[ActiveMorph]:
        candidates = [r for r in self.rules if ev.amount >= r.min_amount and (self.enabled_presets is None or r.preset in self.enabled_presets)]
        if ev.preset:
            candidates = [r for r in candidates if r.preset == ev.preset]
        if not candidates:
            return None
        rule = max(candidates, key=lambda r: r.min_amount)
        active = ActiveMorph(rule.preset, rule.morph, self.clock() + rule.duration_s)
        self._prune()
        self._active.append(active)
        self._active = self._active[-self.max_stack:]
        return active

    def current(self) -> MorphParams:
        self._prune()
        m = self.base
        for a in self._active:  # later tips win per-field
            m = m.merged(a.morph)
        return m

    def active(self) -> List[Dict]:
        self._prune()
        return [{"preset": a.preset, "expires_in_s": round(a.expires_at - self.clock(), 2)} for a in self._active]

    def _prune(self) -> None:
        now = self.clock()
        self._active = [a for a in self._active if a.expires_at > now]

"""Request / response models for the voice API."""

from __future__ import annotations

from typing import Literal, Optional

from pydantic import BaseModel, Field

from .morph import MorphParams

Engine = Literal["xtts_v2", "fish_speech", "dev_tone"]


class EnrollRequest(BaseModel):
    wallet: str = Field(..., pattern=r"^0x[0-9a-fA-F]{40}$")
    consent_id: str = Field(..., pattern=r"^vc_")
    clip_b64: str = Field(..., description="base64 WAV (pcm16 mono), ~6 s of the consenting speaker")
    engine: Engine = "xtts_v2"
    language: str = "en"


class SessionCreate(BaseModel):
    voice_profile_id: str
    consent_id: str = Field(..., pattern=r"^vc_")
    form_id: Optional[str] = None
    video_session_id: Optional[str] = Field(None, description="Forge morph session id; shares the A/V clock")
    base_morph: MorphParams = Field(default_factory=MorphParams)
    enabled_presets: Optional[list[str]] = None


class TipRequest(BaseModel):
    amount: float = Field(..., gt=0)
    preset: Optional[str] = None
    tipper: Optional[str] = None


class RevokeRequest(BaseModel):
    consent_id: str


class VideoPtsReport(BaseModel):
    audio_pts_ms: float
    video_pts_ms: float

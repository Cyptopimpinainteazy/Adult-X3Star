"""Consent checks against Prompt Forge. Every clip ingest, session start and live utterance
goes through here. Own voice only: a clip is accepted only if its sha256 equals the clip that
Forge verified (spoken-phrase liveness + speaker match) when the VoiceConsent was created."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Optional, Protocol

import httpx


@dataclass
class ConsentStatus:
    valid: bool
    code: Optional[str] = None
    wallet: Optional[str] = None
    reference_clip_hash: Optional[str] = None


class ConsentClient(Protocol):
    async def check(self, consent_id: str, *, wallet: Optional[str] = None, kind: str = "voice") -> ConsentStatus: ...


class HttpConsentClient:
    def __init__(self, forge_url: str, internal_token: str, timeout: float = 3.0) -> None:
        self._url = forge_url.rstrip("/")
        self._headers = {"X-Forge-Internal-Token": internal_token}
        self._timeout = timeout

    async def check(self, consent_id: str, *, wallet: Optional[str] = None, kind: str = "voice") -> ConsentStatus:
        params = {"kind": kind}
        if wallet:
            params["wallet"] = wallet.lower()
        try:
            async with httpx.AsyncClient(timeout=self._timeout) as c:
                r = await c.get(f"{self._url}/internal/consent/{consent_id}/check", params=params, headers=self._headers)
            r.raise_for_status()
            d = r.json()
        except Exception:  # fail closed
            return ConsentStatus(valid=False, code="consent_check_unavailable")
        if not d.get("valid"):
            return ConsentStatus(valid=False, code=d.get("code", "consent_invalid"))
        c = d.get("consent") or {}
        return ConsentStatus(valid=True, wallet=c.get("wallet"), reference_clip_hash=c.get("referenceClipHash"))


class VoiceMatcher(Protocol):
    """Speaker verification (e.g. SpeechBrain ECAPA-TDNN). Used by Forge at consent time and
    optionally here for spot checks of live input. TODO(prod): implement."""

    def score(self, reference_pcm: bytes, candidate_pcm: bytes, sample_rate: int) -> float: ...


class UnconfiguredVoiceMatcher:
    def score(self, reference_pcm: bytes, candidate_pcm: bytes, sample_rate: int) -> float:
        raise NotImplementedError("voice matcher not configured")

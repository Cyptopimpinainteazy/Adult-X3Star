"""In-memory voice profile + live session registry (swap for an encrypted store / Redis).
Purging a consent drops every embedding derived from it and closes its live sessions."""

from __future__ import annotations

import uuid
from dataclasses import dataclass, field
from typing import Dict, List, Optional

from .adapters.base import SpeakerEmbedding
from .morph import TipTriggerHandler
from .sync import AVClock


@dataclass
class VoiceProfile:
    id: str
    engine: str
    language: str
    embedding: SpeakerEmbedding

    @property
    def consent_id(self) -> str:
        return self.embedding.consent_id

    def public(self) -> dict:
        return {"id": self.id, "engine": self.engine, "language": self.language, "consent_id": self.consent_id, "wallet": self.embedding.wallet, "clip_sha256": self.embedding.clip_sha256}


@dataclass
class LiveSession:
    id: str
    profile_id: str
    consent_id: str
    form_id: Optional[str]
    video_session_id: Optional[str]
    clock: AVClock
    tips: TipTriggerHandler = field(default_factory=TipTriggerHandler)
    sockets: List[object] = field(default_factory=list)
    revoked: bool = False


class Store:
    def __init__(self) -> None:
        self.profiles: Dict[str, VoiceProfile] = {}
        self.sessions: Dict[str, LiveSession] = {}

    def add_profile(self, engine: str, language: str, emb: SpeakerEmbedding) -> VoiceProfile:
        p = VoiceProfile(id=f"vp_{uuid.uuid4().hex}", engine=engine, language=language, embedding=emb)
        self.profiles[p.id] = p
        return p

    def add_session(self, profile: VoiceProfile, form_id: Optional[str], video_session_id: Optional[str]) -> LiveSession:
        sid = f"vs_{uuid.uuid4().hex}"
        s = LiveSession(id=sid, profile_id=profile.id, consent_id=profile.consent_id, form_id=form_id, video_session_id=video_session_id, clock=AVClock(session_id=video_session_id or sid))
        self.sessions[sid] = s
        return s

    def purge_consent(self, consent_id: str) -> dict:
        dropped = [pid for pid, p in self.profiles.items() if p.consent_id == consent_id]
        for pid in dropped:
            del self.profiles[pid]
        killed = []
        for s in self.sessions.values():
            if s.consent_id == consent_id and not s.revoked:
                s.revoked = True
                killed.append(s)
        return {"profiles": dropped, "sessions": killed}

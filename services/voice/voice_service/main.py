"""FastAPI app: own-voice enrollment (REST), streaming synthesis (WebSocket), tip morphs, A/V sync, revocation.

Run:  FORGE_ADULT_ENABLED=1 FORGE_INTERNAL_TOKEN=... uvicorn voice_service.main:app --port 8090

WebSocket protocol  /v1/stream/{session_id}
  client -> server (JSON text frames)
    {"type": "say", "text": "...", "pts_ms": 1234.5?}      synthesize; optional target video pts
    {"type": "tip", "amount": 25, "preset": "intense"?}    tip-triggered morph overlay
    {"type": "morph", "pitch_semitones": 2, ...}           creator changes base morph
    {"type": "video_pts", "audio_pts_ms": .., "video_pts_ms": ..}   drift report from video worker
  server -> client
    {"type": "ready", "session_id", "sample_rate", "engine"}
    {"type": "chunk", "seq", "pts_ms", "duration_ms", "sample_rate", "final", "morph"}  then ONE binary frame (pcm16 LE mono)
    {"type": "utterance_end", "end_pts_ms"}
    {"type": "tip_applied", "preset", "active"} | {"type": "error", "code", "message"}
  Close codes: 4401 unauthorized, 4403 consent revoked/invalid, 4404 unknown session.
"""

from __future__ import annotations

import base64
import binascii
import hashlib
import io
import time
import wave
from typing import Optional

from fastapi import Depends, FastAPI, Header, HTTPException, WebSocket, WebSocketDisconnect

from .adapters import get_adapter
from .config import Settings, get_settings
from .consent import ConsentClient, HttpConsentClient
from .jobs import GpuRequirements, MinerJob
from .morph import MorphParams, TipEvent
from .schemas import EnrollRequest, RevokeRequest, SessionCreate, TipRequest, VideoPtsReport
from .store import Store


def decode_wav(clip_b64: str, settings: Settings) -> tuple[bytes, int, float]:
    try:
        raw = base64.b64decode(clip_b64, validate=True)
    except (binascii.Error, ValueError):
        raise HTTPException(400, detail="clip_b64 is not valid base64")
    try:
        with wave.open(io.BytesIO(raw)) as w:
            if w.getsampwidth() != 2 or w.getnchannels() != 1:
                raise HTTPException(415, detail="clip must be pcm16 mono WAV")
            sr = w.getframerate()
            pcm = w.readframes(w.getnframes())
    except wave.Error:
        raise HTTPException(415, detail="clip must be a WAV file")
    seconds = len(pcm) / 2 / sr
    if not settings.min_ref_seconds <= seconds <= settings.max_ref_seconds:
        raise HTTPException(400, detail=f"clip must be {settings.min_ref_seconds}-{settings.max_ref_seconds} s (got {seconds:.1f} s)")
    return raw, sr, seconds


def create_app(settings: Optional[Settings] = None, consent_client: Optional[ConsentClient] = None) -> FastAPI:
    settings = settings or get_settings()
    if not settings.enabled:
        raise RuntimeError("FORGE_ADULT_ENABLED is not set: the voice service stays off")
    consent = consent_client or HttpConsentClient(settings.forge_url, settings.internal_token)
    store = Store()
    app = FastAPI(title="x3STAR voice (adult, opt-in)", version="0.1.0")
    app.state.store = store

    def internal(x_forge_internal_token: str = Header(default="")) -> None:
        if not settings.internal_token or x_forge_internal_token != settings.internal_token:
            raise HTTPException(401, detail="internal token required")

    async def require_voice_consent(consent_id: str, wallet: Optional[str] = None):
        st = await consent.check(consent_id, wallet=wallet, kind="voice")
        if not st.valid:
            raise HTTPException(410 if st.code == "consent_revoked" else 403, detail=st.code or "consent_invalid")
        return st

    @app.get("/healthz")
    def healthz():
        return {"ok": True, "service": "voice", "default_engine": settings.default_engine}

    @app.post("/v1/voices/enroll", status_code=201, dependencies=[Depends(internal)])
    async def enroll(req: EnrollRequest):
        st = await require_voice_consent(req.consent_id, req.wallet)
        raw, sr, seconds = decode_wav(req.clip_b64, settings)
        clip_hash = hashlib.sha256(raw).hexdigest()
        # Own voice only: must be the exact clip Forge verified against the spoken liveness phrase.
        if not st.reference_clip_hash or clip_hash != st.reference_clip_hash:
            raise HTTPException(403, detail="clip_not_consented")
        try:
            adapter = get_adapter(req.engine, model_dir=settings.model_dir, device=settings.device)
            with wave.open(io.BytesIO(raw)) as w:
                pcm = w.readframes(w.getnframes())
            emb = adapter.clone_embedding(pcm, sr, consent_id=req.consent_id, wallet=req.wallet.lower(), clip_sha256=clip_hash, language=req.language)
        except NotImplementedError as e:
            raise HTTPException(501, detail=str(e))
        profile = store.add_profile(req.engine, req.language, emb)
        del raw, pcm  # reference audio is not retained
        return {"voice_profile": profile.public(), "reference_seconds": round(seconds, 2)}

    @app.post("/v1/sessions", status_code=201, dependencies=[Depends(internal)])
    async def create_session(req: SessionCreate):
        profile = store.profiles.get(req.voice_profile_id)
        if not profile or profile.consent_id != req.consent_id:
            raise HTTPException(404, detail="voice profile not found for this consent")
        await require_voice_consent(req.consent_id, profile.embedding.wallet)
        s = store.add_session(profile, req.form_id, req.video_session_id)
        s.tips.base = req.base_morph
        s.tips.enabled_presets = set(req.enabled_presets) if req.enabled_presets else None
        return {"session_id": s.id, "stream_path": f"/v1/stream/{s.id}", "clock": {"session_id": s.clock.session_id, "unit": "ms"}}

    @app.post("/v1/sessions/{session_id}/tip", dependencies=[Depends(internal)])
    async def tip(session_id: str, req: TipRequest):
        s = store.sessions.get(session_id)
        if not s or s.revoked:
            raise HTTPException(404, detail="session not found")
        applied = s.tips.on_tip(TipEvent(session_id=session_id, **req.model_dump()))
        return {"applied": applied.preset if applied else None, "active": s.tips.active(), "morph": s.tips.current().model_dump()}

    @app.post("/v1/sessions/{session_id}/video-pts", dependencies=[Depends(internal)])
    async def video_pts(session_id: str, req: VideoPtsReport):
        s = store.sessions.get(session_id)
        if not s:
            raise HTTPException(404, detail="session not found")
        return {"correction_ms": s.clock.on_video_pts(req.video_pts_ms, req.audio_pts_ms), "video_offset_ms": s.clock.video_offset_ms}

    @app.post("/v1/internal/revoke", dependencies=[Depends(internal)])
    async def revoke(req: RevokeRequest):
        res = store.purge_consent(req.consent_id)
        for s in res["sessions"]:
            for ws in list(s.sockets):
                try:
                    await ws.close(code=4403, reason="consent_revoked")
                except Exception:
                    pass
        return {"purged_profiles": res["profiles"], "closed_sessions": [s.id for s in res["sessions"]]}

    @app.get("/v1/jobs/contract")
    def job_contract():
        return {"queue": "adult.voice.v1", "schema": MinerJob.model_json_schema(), "gpu_presets": {
            "voice.enroll": GpuRequirements(min_vram_gb=6, min_compute_capability="7.5", cuda="12.1", est_runtime_s=5).model_dump(),
            "voice.stream": GpuRequirements(min_vram_gb=8, min_compute_capability="7.5", cuda="12.1", est_runtime_s=0).model_dump()}}

    @app.websocket("/v1/stream/{session_id}")
    async def stream(ws: WebSocket, session_id: str):
        token = ws.headers.get("x-forge-internal-token") or ws.query_params.get("token")
        if not settings.internal_token or token != settings.internal_token:
            await ws.close(code=4401)
            return
        s = store.sessions.get(session_id)
        if not s or s.revoked:
            await ws.close(code=4404)
            return
        profile = store.profiles.get(s.profile_id)
        adapter = get_adapter(profile.engine, model_dir=settings.model_dir, device=settings.device)
        await ws.accept()
        s.sockets.append(ws)
        await ws.send_json({"type": "ready", "session_id": s.id, "sample_rate": adapter.sample_rate, "engine": profile.engine})
        last_check = 0.0
        try:
            while True:
                msg = await ws.receive_json()
                kind = msg.get("type")
                if kind == "tip":
                    applied = s.tips.on_tip(TipEvent(session_id=s.id, amount=float(msg.get("amount", 0)) or 0.01, preset=msg.get("preset")))
                    await ws.send_json({"type": "tip_applied", "preset": applied.preset if applied else None, "active": s.tips.active()})
                elif kind == "morph":
                    s.tips.base = MorphParams(**{k: v for k, v in msg.items() if k != "type"})
                elif kind == "video_pts":
                    s.clock.on_video_pts(float(msg["video_pts_ms"]), float(msg["audio_pts_ms"]))
                elif kind == "say":
                    if time.monotonic() - last_check >= settings.consent_recheck_s:
                        st = await consent.check(s.consent_id, wallet=profile.embedding.wallet, kind="voice")
                        if not st.valid:
                            s.revoked = True
                            await ws.close(code=4403, reason=st.code or "consent_invalid")
                            return
                        last_check = time.monotonic()
                    s.clock.begin_utterance(msg.get("pts_ms"))
                    morph = s.tips.current()
                    async for chunk in adapter.stream(str(msg.get("text", ""))[:2000], profile.embedding, language=profile.language, morph=morph):
                        if s.revoked:
                            await ws.close(code=4403, reason="consent_revoked")
                            return
                        s.clock.stamp(chunk)
                        await ws.send_json({"type": "chunk", "seq": chunk.seq, "pts_ms": chunk.pts_ms, "duration_ms": round(chunk.duration_ms, 3), "sample_rate": chunk.sample_rate, "final": chunk.is_final, "morph": morph.model_dump()})
                        await ws.send_bytes(chunk.pcm16)
                    await ws.send_json({"type": "utterance_end", "end_pts_ms": round(s.clock.cursor_ms, 3)})
                else:
                    await ws.send_json({"type": "error", "code": "bad_message", "message": f"unknown type {kind!r}"})
        except WebSocketDisconnect:
            pass
        finally:
            if ws in s.sockets:
                s.sockets.remove(ws)

    return app


def _lazy_app():  # uvicorn voice_service.main:app
    try:
        return create_app()
    except RuntimeError as e:  # keep import-safe for tooling when the flag is off
        print(f"[voice] {e}")
        return None


app = _lazy_app()

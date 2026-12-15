"""Voice service tests: dev_tone engine + fake consent client, no GPU needed."""

import base64
import hashlib
import io
import wave

import pytest
from fastapi.testclient import TestClient

from voice_service.config import Settings
from voice_service.consent import ConsentStatus
from voice_service.jobs import GpuRequirements, LocalGpu, MinerJob, validate_job
from voice_service.main import create_app
from voice_service.morph import MorphParams, TipEvent, TipTriggerHandler

WALLET = "0x" + "a" * 40
TOKEN = "test-internal"
H = {"X-Forge-Internal-Token": TOKEN}


def wav_bytes(seconds=6.0, sr=24000, tone=220):
    import numpy as np

    t = np.arange(int(seconds * sr)) / sr
    pcm = (0.2 * np.sin(2 * np.pi * tone * t) * 32767).astype("<i2").tobytes()
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(sr)
        w.writeframes(pcm)
    return buf.getvalue()


CLIP = wav_bytes()


class FakeConsent:
    def __init__(self):
        self.revoked = set()

    async def check(self, consent_id, *, wallet=None, kind="voice"):
        if consent_id in self.revoked:
            return ConsentStatus(valid=False, code="consent_revoked")
        if consent_id != "vc_ok":
            return ConsentStatus(valid=False, code="consent_invalid")
        if wallet and wallet.lower() != WALLET:
            return ConsentStatus(valid=False, code="consent_not_owner")
        return ConsentStatus(valid=True, wallet=WALLET, reference_clip_hash=hashlib.sha256(CLIP).hexdigest())


@pytest.fixture()
def env():
    consent = FakeConsent()
    app = create_app(Settings(enabled=True, internal_token=TOKEN, device="cpu", consent_recheck_s=0), consent_client=consent)
    return TestClient(app), consent


def enroll(client, clip=CLIP, consent_id="vc_ok"):
    return client.post("/v1/voices/enroll", headers=H, json={"wallet": WALLET, "consent_id": consent_id, "clip_b64": base64.b64encode(clip).decode(), "engine": "dev_tone"})


def test_refuses_to_start_without_flag():
    with pytest.raises(RuntimeError):
        create_app(Settings(enabled=False, internal_token=TOKEN))


def test_enroll_requires_internal_token_and_valid_consent(env):
    client, _ = env
    assert client.post("/v1/voices/enroll", json={}).status_code == 401
    assert enroll(client, consent_id="vc_nope").status_code == 403
    assert enroll(client, clip=wav_bytes(tone=330)).json()["detail"] == "clip_not_consented"  # someone else's / different clip
    assert enroll(client, clip=wav_bytes(seconds=1)).status_code in (400, 403)
    r = enroll(client)
    assert r.status_code == 201, r.text
    assert r.json()["voice_profile"]["consent_id"] == "vc_ok"


def test_xtts_stub_returns_501_until_weights_wired(env):
    client, _ = env
    r = client.post("/v1/voices/enroll", headers=H, json={"wallet": WALLET, "consent_id": "vc_ok", "clip_b64": base64.b64encode(CLIP).decode(), "engine": "xtts_v2"})
    assert r.status_code == 501


def test_stream_tip_morph_av_sync_and_revocation(env):
    client, consent = env
    vp = enroll(client).json()["voice_profile"]["id"]
    sess = client.post("/v1/sessions", headers=H, json={"voice_profile_id": vp, "consent_id": "vc_ok", "video_session_id": "ms_1"}).json()
    with client.websocket_connect(sess["stream_path"], headers=H) as ws:
        assert ws.receive_json()["type"] == "ready"
        ws.send_json({"type": "tip", "amount": 30, "preset": "intense"})
        tip = ws.receive_json()
        assert tip["preset"] == "intense"
        ws.send_json({"type": "say", "text": "hello there you", "pts_ms": 1000})
        pts = []
        while True:
            m = ws.receive_json()
            if m["type"] == "utterance_end":
                break
            assert m["type"] == "chunk" and m["morph"]["intensity"] == 1.0
            assert len(ws.receive_bytes()) > 0
            pts.append(m["pts_ms"])
        assert pts[0] == 1000 and pts == sorted(pts)
        consent.revoked.add("vc_ok")
        ws.send_json({"type": "say", "text": "again"})
        with pytest.raises(Exception):
            ws.receive_json()  # server closes with 4403
    r = client.post("/v1/internal/revoke", headers=H, json={"consent_id": "vc_ok"})
    assert vp in r.json()["purged_profiles"]


def test_tip_handler_expiry_and_presets():
    now = [0.0]
    h = TipTriggerHandler(base=MorphParams(pitch_semitones=1), clock=lambda: now[0])
    assert h.on_tip(TipEvent(session_id="s", amount=5)) is None  # below every threshold
    assert h.on_tip(TipEvent(session_id="s", amount=12, preset="chipmunk")).preset == "chipmunk"
    assert h.current().pitch_semitones == 7
    now[0] = 11
    assert h.current().pitch_semitones == 1


def test_miner_job_contract_validation():
    job = MinerJob(jobId="job_1", queue="adult.voice.v1", kind="voice.stream", gpu=GpuRequirements(min_vram_gb=8, min_compute_capability="7.5", cuda="12.1"), inputs={}, deadline=0)
    assert "missing voice consentRef" in validate_job(job, LocalGpu(vram_gb=24, compute_capability="8.9"))
    assert "gpu requirements not met" in validate_job(job, LocalGpu(vram_gb=4, compute_capability="8.6"))

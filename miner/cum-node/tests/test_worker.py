"""Worker against the fake Forge: register, pull, receipts, revocation stop + wipe, switch, gates."""

import base64
import io
import threading
import time
import wave
from pathlib import Path

import numpy as np

from cum_node.identity import verify
from cum_node.receipt import canonical_json

from .conftest import TERMS, gpu_caps

LIKENESS_CONSENT = {"consentId": "lc_1", "kind": "likeness", "token": "t", "expiresAt": 2**41}
GPU16 = {"min_vram_gb": 16, "min_compute_capability": "8.6", "cuda": "12.1"}
GPU12 = {"min_vram_gb": 12, "min_compute_capability": "8.6", "cuda": "12.1"}


def jpeg(i):
    return b"\xff\xd8\xff\xe0" + f"photo{i}".encode() * 50


def wait_for(pred, timeout=5.0, step=0.02):
    end = time.monotonic() + timeout
    while time.monotonic() < end:
        if pred():
            return True
        time.sleep(step)
    return False


def test_register_advertise_and_adult_opt_in(forge, make_worker):
    w = make_worker()
    node = forge.nodes[w.identity.node_id]
    assert node["publicKey"] == w.identity.public_key_b64
    assert node["capabilities"]["dev"] is True and "morph.stream" in node["capabilities"]["runners"]
    assert set(node["queues"]) == {"adult.forge-preview.v1", "adult.morph.v1", "adult.voice.v1"}


def test_adult_queues_off_by_default(forge, make_worker):
    w = make_worker(adult_opt_in=False)
    assert w.queues == [] and forge.nodes[w.identity.node_id]["queues"] == []
    forge.add_job({"jobId": "job_x", "queue": "adult.forge-preview.v1", "kind": "forge.preview", "gpu": GPU12, "inputs": {"kind": "synthetic"}})
    assert w.run_once() is None
    assert forge.jobs["job_x"]["status"] == "queued"


def test_preview_job_submits_signed_receipt_and_wipes(forge, make_worker):
    w = make_worker()
    forge.add_job({"jobId": "job_p", "queue": "adult.forge-preview.v1", "kind": "forge.preview", "gpu": GPU12, "inputs": {"formId": "ff_1", "version": 1, "kind": "synthetic", "prompt": "chrome android", "morph": {"species": "android"}}})
    assert w.run_once() == "submitted"
    res = forge.results[0]
    rc = res["receipt"]
    assert rc["jobId"] == "job_p" and rc["nodeId"] == w.identity.node_id and rc["resultHash"] == res["resultHash"]
    assert rc["outputs"][0]["name"] == "preview.png" and rc["devMode"] is True
    assert verify(w.identity.public_key_b64, canonical_json(rc).encode(), res["signature"])
    assert not (w.cfg.jobs_dir / "job_p").exists()


def test_revocation_mid_stream_stops_wipes_and_acks(forge, make_worker):
    w = make_worker()
    media = {f"ff_L/ref_{i}": jpeg(i) for i in range(5)}
    forge.add_job({"jobId": "job_s", "queue": "adult.morph.v1", "kind": "morph.stream", "gpu": GPU16, "consentRef": LIKENESS_CONSENT,
                   "inputs": {"sessionId": "ms_1", "formId": "ff_L", "version": 1, "kind": "likeness", "prompt": "me", "likenessConsentId": "lc_1"}}, media=media)
    out = {}
    t = threading.Thread(target=lambda: out.setdefault("r", w.run_once()))
    t.start()
    jobdir = w.cfg.jobs_dir / "job_s"
    assert wait_for(lambda: len(forge.media_served) == 5 and len(forge.heartbeats) >= 1)
    assert (jobdir / "in").exists() and len(list((jobdir / "in").iterdir())) == 5  # media on disk while running
    revoked_at = time.monotonic()
    forge.revoked.add("lc_1")
    assert wait_for(lambda: any(a["type"] == "stopped" for a in forge.acks), timeout=3)
    stop_latency = time.monotonic() - revoked_at
    t.join(5)
    assert out["r"] == "stopped"
    ack = next(a for a in forge.acks if a["type"] == "stopped")
    assert ack["reason"] == "consent_revoked" and ack["wiped"] is True
    assert not jobdir.exists()
    assert forge.results == []  # nothing submitted after revocation
    assert stop_latency < 2.5  # heartbeat <= 2 s (0.2 s in tests) + wipe


def test_switch_control_crossfades_then_end_submits(forge, make_worker):
    w = make_worker()
    forge.add_job({"jobId": "job_w", "queue": "adult.morph.v1", "kind": "morph.stream", "gpu": GPU16,
                   "inputs": {"sessionId": "ms_2", "formId": "ff_A", "version": 1, "kind": "synthetic", "prompt": "demon"}})
    out = {}
    t = threading.Thread(target=lambda: out.setdefault("r", w.run_once()))
    t.start()
    assert wait_for(lambda: len(forge.heartbeats) >= 1)
    forge.push_control("job_w", {"type": "switch_form", "formId": "ff_B", "version": 3, "kind": "synthetic", "prompt": "angel", "transitionMs": 300})
    assert wait_for(lambda: w.last_runner and any(e["type"] == "crossfade" for e in w.last_runner.events))
    fade = next(e for e in w.last_runner.events if e["type"] == "crossfade")
    assert fade["from"] == "ff_A" and fade["to"] == "ff_B" and fade["transitionMs"] == 300
    forge.push_control("job_w", {"type": "end"})
    t.join(5)
    assert out["r"] == "submitted"
    acked = [a for a in forge.acks if a["type"] == "control"]
    assert [a["reason"] for a in acked] == ["switch_form", "end"] and all(a["seq"] for a in acked)
    assert forge.results[0]["receipt"]["kind"] == "morph.stream"


def test_vram_gate_releases_oversized_job(forge, make_worker):
    w = make_worker(caps=gpu_caps(24), dev_mode=False)
    forge.add_job({"jobId": "job_big", "queue": "adult.morph.v1", "kind": "morph.stream", "gpu": {"min_vram_gb": 48, "min_compute_capability": "8.6", "cuda": "12.1"}, "inputs": {"kind": "synthetic"}})
    assert w.run_once() == "released"
    assert forge.releases[0]["jobId"] == "job_big" and "gpu_requirements_not_met" in forge.releases[0]["reason"]
    assert forge.jobs["job_big"]["status"] == "queued" and w.last_runner is None
    assert not (w.cfg.jobs_dir / "job_big").exists()


def test_likeness_job_without_consent_ref_is_released(forge, make_worker):
    w = make_worker()
    forge.add_job({"jobId": "job_nc", "queue": "adult.morph.v1", "kind": "morph.keyframe", "gpu": GPU12, "inputs": {"formId": "ff_L", "kind": "likeness"}}, media={"ff_L/ref_0": jpeg(0)})
    assert w.run_once() == "released"
    assert "missing_consent_ref" in forge.releases[0]["reason"] and forge.media_served == []


def test_heartbeat_lost_fails_closed(forge, make_worker):
    w = make_worker()
    forge.heartbeat_hook = lambda job_id, n: {"_status": 503}
    forge.add_job({"jobId": "job_hb", "queue": "adult.morph.v1", "kind": "morph.stream", "gpu": GPU16, "inputs": {"sessionId": "s", "formId": "ff_A", "version": 1, "kind": "synthetic"}})
    assert w.run_once() == "stopped"
    assert any(a["type"] == "stopped" and a["reason"] == "heartbeat_lost" for a in forge.acks)
    assert not (w.cfg.jobs_dir / "job_hb").exists()


def _wav(seconds=6.0, sr=24000):
    t = np.arange(int(seconds * sr)) / sr
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wv:
        wv.setnchannels(1)
        wv.setsampwidth(2)
        wv.setframerate(sr)
        wv.writeframes((0.2 * np.sin(2 * np.pi * 200 * t) * 32767).astype("<i2").tobytes())
    return buf.getvalue()


def test_voice_enroll_and_stream_in_process_dev_tone(forge, make_worker):
    w = make_worker()
    vref = {"consentId": "vc_1", "kind": "voice", "token": "t", "expiresAt": 2**41}
    gpu = {"min_vram_gb": 6, "min_compute_capability": "7.5", "cuda": "12.1"}
    forge.add_job({"jobId": "job_ve", "queue": "adult.voice.v1", "kind": "voice.enroll", "gpu": gpu, "consentRef": vref, "inputs": {"wallet": "0x" + "a" * 40}}, media={"voice_reference": _wav()})
    assert w.run_once() == "submitted"
    forge.add_job({"jobId": "job_vs", "queue": "adult.voice.v1", "kind": "voice.stream", "gpu": gpu, "consentRef": vref, "inputs": {"sessionId": "ms_3", "wallet": "0x" + "a" * 40}}, media={"voice_reference": _wav()})
    out = {}
    t = threading.Thread(target=lambda: out.setdefault("r", w.run_once()))
    t.start()
    assert wait_for(lambda: len([h for h in forge.heartbeats if h["jobId"] == "job_vs"]) >= 1)
    forge.push_control("job_vs", {"type": "tip", "amount": 30, "preset": "intense"})
    forge.push_control("job_vs", {"type": "say", "text": "hello there you", "pts_ms": 500})
    time.sleep(0.6)
    forge.push_control("job_vs", {"type": "end"})
    t.join(5)
    assert out["r"] == "submitted"
    names = [o["name"] for r in forge.results for o in r["receipt"]["outputs"]]
    assert names == ["enroll_report.json", "voice_summary.json"]


def test_media_integrity_mismatch_fails_job(forge, make_worker):
    w = make_worker()
    forge.add_job({"jobId": "job_bad", "queue": "adult.morph.v1", "kind": "morph.keyframe", "gpu": GPU12, "consentRef": LIKENESS_CONSENT,
                   "inputs": {"formId": "ff_L", "version": 1, "kind": "likeness"}}, media={"ff_L/ref_0": jpeg(0)})
    forge.jobs["job_bad"]["inputs"]["media"][0]["sha256"] = "0" * 64  # tampered in transit
    assert w.run_once() == "failed"
    assert "MediaIntegrityError" in forge.results[0]["error"]
    assert not (w.cfg.jobs_dir / "job_bad").exists()

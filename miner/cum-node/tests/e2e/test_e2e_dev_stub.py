"""End-to-end: real Forge (node backend/forge/server.js, FORGE_DEV_STUBS=1) + real cum-node worker (dev mode).

Covers signed registration, adult queue opt-in, preview jobs (synthetic and likeness: real signed media
fetch + sha256 check), a live morph.stream with a mid-stream switch, then consent revocation stopping
the stream, wiping job media and acking, all verified in Forge's SQLite DB."""

import json
import os
import shutil
import socket
import sqlite3
import subprocess
import threading
import time
from pathlib import Path

import httpx
import pytest

from cum_node.config import REPO_ROOT, Config
from cum_node.forge_client import ForgeClient
from cum_node.identity import NodeIdentity
from cum_node.probe import Capabilities
from cum_node.worker import Worker

FORGE_DIR = REPO_ROOT / "backend/forge"
DRIVER = Path(__file__).with_name("forge_driver.js")

pytestmark = pytest.mark.skipif(
    not shutil.which("node") or not (FORGE_DIR / "node_modules/express").exists() or not (FORGE_DIR / "node_modules/ethers").exists(),
    reason="needs node + `npm install` in backend/forge (express, multer, ethers)",
)


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


@pytest.fixture()
def forge_server(tmp_path):
    port = free_port()
    db = tmp_path / "forge.db"
    env = {**os.environ, "FORGE_ADULT_ENABLED": "1", "FORGE_DEV_STUBS": "1", "FORGE_PORT": str(port), "FORGE_HOST": "127.0.0.1", "FORGE_DB_FILE": str(db), "FORGE_MINER_ENROLL_TOKEN": "e2e-enroll", "FORGE_INTERNAL_TOKEN": "e2e-internal", "VOICE_SERVICE_URL": "http://127.0.0.1:9"}
    proc = subprocess.Popen(["node", "server.js"], cwd=FORGE_DIR, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    base = f"http://127.0.0.1:{port}"
    for _ in range(100):
        try:
            if httpx.get(base + "/api/forge/health", timeout=0.5).status_code == 200:
                break
        except httpx.HTTPError:
            time.sleep(0.05)
    else:
        proc.kill()
        pytest.fail("forge did not start: " + proc.stdout.read().decode()[:500])
    yield base, db
    proc.terminate()
    proc.wait(5)


def drive(base, *args):
    out = subprocess.run(["node", str(DRIVER), base, *args], capture_output=True, text=True, timeout=30)
    assert out.returncode == 0, out.stderr
    return json.loads(out.stdout)


def q(db, sql, *p):
    con = sqlite3.connect(db)
    con.row_factory = sqlite3.Row
    try:
        return [dict(r) for r in con.execute(sql, p).fetchall()]
    finally:
        con.close()


def wait_for(pred, timeout=8.0):
    end = time.monotonic() + timeout
    while time.monotonic() < end:
        if pred():
            return True
        time.sleep(0.05)
    return False


def test_e2e_forge_dev_stub_and_miner(forge_server, tmp_path):
    base, db = forge_server
    cfg = Config(forge_url=base, enroll_token="e2e-enroll", key_path=tmp_path / "node.pem", work_dir=tmp_path / "work", adult_opt_in=True, adult_terms_version="adult-node-operator/2026-11", comfyui_url="http://127.0.0.1:9", heartbeat_interval_s=0.3, stream_fps=30, dev_mode=True, voice_engine="dev_tone")
    ident = NodeIdentity.load_or_create(cfg.key_path)
    w = Worker(cfg, ident, ForgeClient(base, ident, enroll_token=cfg.enroll_token), Capabilities(gpu=None, cpu="e2e", dev=True))
    w.startup()
    node = q(db, "SELECT * FROM miner_nodes WHERE id = ?", ident.node_id)[0]
    assert node["adult_opt_in_at"] and len(json.loads(node["queues"])) == 3

    # 1) synthetic preview
    syn = drive(base, "synthetic")
    assert w.run_once() == "submitted"
    rc = q(db, "SELECT * FROM job_receipts WHERE job_id = ?", syn["previewJobId"])[0]
    assert rc["node_id"] == ident.node_id and rc["verification"] == "unverified"
    assert q(db, "SELECT status FROM jobs WHERE id = ?", syn["previewJobId"])[0]["status"] == "submitted"

    # 2) likeness: preview (signed media fetch) then live stream
    lk = drive(base, "likeness")
    assert w.run_once() == "submitted"  # likeness preview pulls 5 consented photos through /miner/jobs/:id/media

    out = {}
    t = threading.Thread(target=lambda: out.setdefault("r", w.run_once()))
    t.start()
    assert wait_for(lambda: w.current is not None and w.current.state == "streaming")
    jobdir = cfg.jobs_dir / lk["morphJobId"]
    assert len(list((jobdir / "in").iterdir())) == 5

    drive(base, "switch", lk["sessionId"], syn["formId"])  # mid-stream switch to the synthetic form
    assert wait_for(lambda: any(e["type"] == "crossfade" and e["to"] == syn["formId"] for e in w.last_runner.events))

    t0 = time.monotonic()
    rv = drive(base, "revoke", lk["consentId"])
    assert lk["morphJobId"] in rv["cancelledJobs"]
    t.join(10)
    assert out["r"] == "stopped" and time.monotonic() - t0 < 3.0
    job = q(db, "SELECT status, acked_at, ack_reason, wiped FROM jobs WHERE id = ?", lk["morphJobId"])[0]
    assert job["status"] == "cancelled" and job["acked_at"] and job["wiped"] == 1
    assert not jobdir.exists() and list(cfg.jobs_dir.iterdir()) == []
    assert q(db, "SELECT * FROM job_receipts WHERE job_id = ?", lk["morphJobId"]) == []

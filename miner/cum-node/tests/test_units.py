"""Identity, receipts, media sweep, probe parsing, config, ComfyUI graph + client."""

import json
import shutil
import subprocess
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import pytest

from cum_node.config import REPO_ROOT, load_config
from cum_node.context import JobStopped
from cum_node.identity import NodeIdentity, request_message, verify
from cum_node.media import JobTmp, sweep
from cum_node.probe import Capabilities, GpuInfo, meets, parse_nvidia_smi
from cum_node.receipt import Output, build_receipt, canonical_json, result_hash, sign_receipt
from cum_node.runners.comfyui import ComfyUIClient, build_keyframe_graph, load_workflow


def test_identity_persists_and_signs(tmp_path):
    a = NodeIdentity.load_or_create(tmp_path / "k.pem")
    b = NodeIdentity.load_or_create(tmp_path / "k.pem")
    assert a.node_id == b.node_id and a.node_id.startswith("cn_") and len(a.node_id) == 35
    assert oct((tmp_path / "k.pem").stat().st_mode & 0o777) == "0o600"
    h = a.sign_request("POST", "/api/forge/miner/jobs/x/heartbeat", b'{"a":1}')
    msg = request_message("POST", "/api/forge/miner/jobs/x/heartbeat", h["X-Node-Timestamp"], h["X-Node-Nonce"], b'{"a":1}')
    assert verify(a.public_key_b64, msg, h["X-Node-Signature"])
    assert not verify(a.public_key_b64, msg + b"x", h["X-Node-Signature"])


def test_receipt_signing_and_tamper_detection():
    ident = NodeIdentity.ephemeral()
    outs = [Output("b.png", "b" * 64, 10), Output("a.json", "a" * 64, 5)]
    rc = build_receipt(job={"jobId": "job_1", "kind": "forge.preview", "queue": "adult.forge-preview.v1"}, node_id=ident.node_id, outputs=outs, started_ms=1, finished_ms=2, runner="R", runner_version="0.1", gpu_name=None, dev_mode=True)
    assert rc["resultHash"] == result_hash(list(reversed(outs)))  # order independent
    sig = sign_receipt(ident, rc)
    assert verify(ident.public_key_b64, canonical_json(rc).encode(), sig)
    assert not verify(ident.public_key_b64, canonical_json({**rc, "finishedAt": 3}).encode(), sig)
    with pytest.raises(TypeError):
        canonical_json({**rc, "score": 0.5})


@pytest.mark.skipif(not shutil.which("node"), reason="node not installed")
def test_canonical_json_matches_forge_js():
    rc = {"v": 1, "jobId": "job_é", "outputs": [{"name": "x", "bytes": 3}], "nested": {"z": None, "a": True}, "s": 'q"uote/\\'}
    js = REPO_ROOT / "backend/forge/src/middleware/nodeAuth.js"
    out = subprocess.run(["node", "-e", f"const {{canonicalJson}}=require({json.dumps(str(js))});process.stdout.write(canonicalJson(JSON.parse(process.argv[1])))", json.dumps(rc)], capture_output=True, text=True, cwd=REPO_ROOT / "backend/forge")
    if out.returncode != 0 and "Cannot find module" in out.stderr:
        pytest.skip("forge node_modules not installed")
    assert out.stdout == canonical_json(rc)


def test_sweep_and_wipe(tmp_path):
    jobs = tmp_path / "jobs"
    t = JobTmp(jobs, "job_old")
    t.input_path("ref").write_bytes(b"secret")
    (jobs / "stray.bin").write_bytes(b"x")
    assert sweep(jobs) == 2 and list(jobs.iterdir()) == []
    t2 = JobTmp(jobs, "../../etc/passwd")
    assert t2.root.parent == jobs  # path traversal neutralised
    t2.output_path("o").write_bytes(b"1")
    assert t2.wipe() and not t2.root.exists()


def test_probe_parse_and_gate():
    g = parse_nvidia_smi("NVIDIA GeForce RTX 4090, 24564, 8.9, 550.54\n", "| NVIDIA-SMI 550.54  Driver Version: 550.54  CUDA Version: 12.4 |")
    assert g.name.endswith("4090") and round(g.vram_gb) == 24 and g.cuda == "12.4"
    caps = Capabilities(gpu=g, cpu="x", dev=False)
    assert meets(caps, {"min_vram_gb": 16, "min_compute_capability": "8.6"})
    assert not meets(caps, {"min_vram_gb": 48, "min_compute_capability": "8.6"})
    assert not meets(Capabilities(gpu=GpuInfo("T4", 16, "7.5"), cpu="x", dev=False), {"min_vram_gb": 12, "min_compute_capability": "8.6"})
    assert not meets(Capabilities(gpu=None, cpu="x", dev=False), {"min_vram_gb": 6, "min_compute_capability": "7.5"})


def test_config_adult_off_by_default_and_needs_terms(tmp_path):
    assert load_config(env={}).active_queues == []
    assert load_config(env={"CUM_NODE_ADULT_OPT_IN": "1"}).active_queues == []  # no terms version
    cfg = load_config(env={"CUM_NODE_ADULT_OPT_IN": "1", "CUM_NODE_ADULT_TERMS_VERSION": "t", "CUM_NODE_QUEUES": "adult.voice.v1"})
    assert cfg.active_queues == ["adult.voice.v1"]
    toml = tmp_path / "c.toml"
    toml.write_text('[forge]\nurl = "http://f:3010"\n[adult]\nopt_in = true\nterms_version = "t"\n[dev]\ndev_mode = true\n')
    cfg = load_config(str(toml), env={})
    assert cfg.forge_url == "http://f:3010" and cfg.dev_mode and cfg.voice_engine == "dev_tone" and len(cfg.active_queues) == 3
    assert cfg.heartbeat_interval_s <= 2.0


def test_keyframe_graph_synthetic_and_likeness(tmp_path):
    wf = load_workflow(REPO_ROOT / "docs/architecture/comfyui/x3star-realtime-morph.workflow.json")
    job = {"jobId": "job_1", "consentRef": {"consentId": "lc_1", "kind": "likeness"}, "inputs": {"sessionId": "ms_1", "formId": "ff_1", "version": 2}}
    syn = build_keyframe_graph(wf, job=job, form={"formId": "ff_1", "version": 2, "kind": "synthetic", "pipeline": {"seed": 7}}, ref_paths=[], out_dir=tmp_path, forge_url="http://f")
    assert not {"20", "21", "22", "23", "31", "40", "42", "43"} & set(syn)
    assert syn["26"]["inputs"]["model"] == ["11", 0] and syn["26"]["inputs"]["seed"] == 7
    assert syn["90"]["inputs"]["images"] == ["27", 0] and json.loads(syn["3"]["inputs"]["form_json"])["formId"] == "ff_1"
    assert "${" not in json.dumps(syn) and "_title" not in json.dumps(syn)
    lik = build_keyframe_graph(wf, job=job, form={"formId": "ff_1", "version": 2, "kind": "likeness"}, ref_paths=[tmp_path / "r0.jpg"], out_dir=tmp_path, forge_url="http://f")
    assert lik["22"]["inputs"]["paths"] == [str(tmp_path / "r0.jpg")] and lik["90"]["inputs"]["images"] == ["31", 0]
    assert lik["23"]["inputs"]["weight"] == 0.8 and lik["31"]["inputs"]["enabled"] is True
    assert json.loads(lik["2"]["inputs"]["consent_ref"])["consentId"] == "lc_1"
    with pytest.raises(ValueError):
        build_keyframe_graph(wf, job=job, form={"formId": "ff_1", "kind": "likeness"}, ref_paths=[], out_dir=tmp_path, forge_url="http://f")


def test_comfyui_client_submit_wait_and_interrupt_on_stop():
    calls = []

    class H(BaseHTTPRequestHandler):
        def log_message(self, *a):
            pass

        def _j(self, code, obj):
            b = json.dumps(obj).encode()
            self.send_response(code)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(b)))
            self.end_headers()
            self.wfile.write(b)

        def do_GET(self):
            calls.append(("GET", self.path))
            if self.path == "/system_stats":
                return self._j(200, {})
            done = sum(1 for c in calls if c[1].startswith("/history/p1")) > 2
            return self._j(200, {"p1": {"status": {"status_str": "success"}, "outputs": {}}} if done and "p1" in self.path else {})

        def do_POST(self):
            n = int(self.headers.get("Content-Length") or 0)
            self.rfile.read(n)
            calls.append(("POST", self.path))
            return self._j(200, {"prompt_id": "p1" if len([c for c in calls if c[1] == "/prompt"]) == 1 else "p2", "node_errors": {}})

    srv = ThreadingHTTPServer(("127.0.0.1", 0), H)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    try:
        c = ComfyUIClient(f"http://127.0.0.1:{srv.server_address[1]}", "cn_test")
        assert c.available()
        stop = threading.Event()
        assert c.wait(c.submit({"1": {}}), stop, poll_s=0.01)["status"]["status_str"] == "success"
        pid = c.submit({"1": {}})
        stop.set()
        with pytest.raises(JobStopped):
            c.wait(pid, stop)
        assert ("POST", "/interrupt") in calls
    finally:
        srv.shutdown()

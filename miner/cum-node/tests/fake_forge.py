"""In-process fake of Forge's /api/forge/miner/* API. Verifies Ed25519 request signatures and the
enrollment token exactly like backend/forge/src/middleware/nodeAuth.js, and records everything."""

from __future__ import annotations

import hashlib
import json
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Callable, Dict, List, Optional
from urllib.parse import parse_qs, urlparse

from cum_node.identity import request_message, verify

API = "/api/forge/miner"


class FakeForge:
    def __init__(self, enroll_token: str = "enroll") -> None:
        self.enroll_token = enroll_token
        self.nodes: Dict[str, dict] = {}
        self.queues: Dict[str, List[dict]] = {}
        self.jobs: Dict[str, dict] = {}
        self.media: Dict[str, Dict[str, bytes]] = {}
        self.controls: Dict[str, List[dict]] = {}
        self.revoked: set = set()
        self.heartbeats: List[dict] = []
        self.acks: List[dict] = []
        self.results: List[dict] = []
        self.releases: List[dict] = []
        self.media_served: List[str] = []
        self.heartbeat_hook: Optional[Callable[[str, int], Optional[dict]]] = None
        self.nonces: set = set()
        self.seq = 0
        self._lock = threading.Lock()
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), self._handler())
        self.url = f"http://127.0.0.1:{self.server.server_address[1]}"
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)

    def __enter__(self):
        self.thread.start()
        return self

    def __exit__(self, *a):
        self.server.shutdown()
        self.server.server_close()

    # ---- test helpers --------------------------------------------------------------------------
    def add_job(self, job: dict, media: Optional[Dict[str, bytes]] = None) -> dict:
        job = {"status": "queued", "deadline": 2**41, "createdAt": 0, **job}
        if media:
            self.media[job["jobId"]] = media
            job.setdefault("inputs", {})["media"] = [{"name": n, "sha256": hashlib.sha256(b).hexdigest()} for n, b in media.items()]
        self.jobs[job["jobId"]] = job
        self.queues.setdefault(job["queue"], []).append(job)
        return job

    def push_control(self, job_id: str, msg: dict) -> None:
        with self._lock:
            self.seq += 1
            self.controls.setdefault(job_id, []).append({**msg, "seq": self.seq})

    # ---- server --------------------------------------------------------------------------------
    def _handler(self):
        fake = self

        class H(BaseHTTPRequestHandler):
            def log_message(self, *a):  # quiet
                pass

            def _send(self, status: int, body=None, raw: Optional[bytes] = None, headers=None):
                data = raw if raw is not None else (b"" if body is None else json.dumps(body).encode())
                self.send_response(status)
                for k, v in (headers or {}).items():
                    self.send_header(k, v)
                if raw is None and body is not None:
                    self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)

            def _err(self, status, code):
                self._send(status, {"error": {"code": code, "message": code}})

            def _body(self) -> bytes:
                n = int(self.headers.get("Content-Length") or 0)
                return self.rfile.read(n) if n else b""

            def _auth(self, raw: bytes, pub: Optional[str] = None) -> Optional[dict]:
                nid = self.headers.get("X-Node-Id", "")
                node = fake.nodes.get(nid)
                pub = pub or (node and node["publicKey"])
                ts, nonce, sig = self.headers.get("X-Node-Timestamp", ""), self.headers.get("X-Node-Nonce", ""), self.headers.get("X-Node-Signature", "")
                if not pub or not verify(pub, request_message(self.command, self.path, ts, nonce, raw), sig):
                    self._err(401, "bad_node_signature")
                    return None
                if nonce in fake.nonces:
                    self._err(401, "nonce_reused")
                    return None
                fake.nonces.add(nonce)
                return node or {"id": nid}

            def do_GET(self):
                self.route(b"")

            def do_POST(self):
                self.route(self._body())

            def do_PUT(self):
                self.route(self._body())

            def route(self, raw: bytes):
                u = urlparse(self.path)
                p, q = u.path, {k: v[0] for k, v in parse_qs(u.query).items()}
                body = json.loads(raw) if raw else {}
                if p == API + "/nodes/register":
                    if self.headers.get("X-Forge-Enroll-Token") != fake.enroll_token:
                        return self._err(401, "enroll_token_required")
                    if self._auth(raw, body.get("publicKey")) is None:
                        return
                    nid = self.headers["X-Node-Id"]
                    created = nid not in fake.nodes
                    fake.nodes.setdefault(nid, {"id": nid, "publicKey": body["publicKey"], "label": body.get("label"), "queues": [], "capabilities": {}})
                    return self._send(201 if created else 200, {"node": {"id": nid}, "heartbeatIntervalMs": 2000})
                node = self._auth(raw)
                if node is None:
                    return
                if p == API + "/nodes/me":
                    return self._send(200, {"node": node})
                if p == API + "/nodes/me/capabilities":
                    node["capabilities"] = body
                    return self._send(200, {"node": node})
                if p == API + "/nodes/me/queues":
                    if any(x.startswith("adult.") for x in body["queues"]) and not (body.get("adultOptIn") and body.get("termsVersion")):
                        return self._err(403, "adult_opt_in_required")
                    node["queues"] = body["queues"]
                    return self._send(200, {"node": node})
                if p == API + "/jobs/pull":
                    if q.get("queue") not in node["queues"]:
                        return self._err(403, "queue_not_opted_in")
                    for job in fake.queues.get(q["queue"], []):
                        if job["status"] == "queued":
                            job["status"], job["minerId"] = "running", node["id"]
                            return self._send(200, {"job": job, "heartbeatIntervalMs": 2000})
                    return self._send(204)
                parts = p[len(API):].split("/")  # ['', 'jobs', id, action]
                if len(parts) == 4 and parts[1] == "jobs":
                    job = fake.jobs.get(parts[2])
                    if not job or job.get("minerId") != node["id"]:
                        return self._err(404, "not_found")
                    action = parts[3]
                    if action == "heartbeat":
                        n = len([h for h in fake.heartbeats if h["jobId"] == job["jobId"]]) + 1
                        fake.heartbeats.append({"jobId": job["jobId"], "n": n, **body})
                        if fake.heartbeat_hook:
                            forced = fake.heartbeat_hook(job["jobId"], n)
                            if forced is not None:
                                if forced.get("_status"):
                                    return self._err(forced["_status"], "boom")
                                return self._send(200, forced)
                        if job["status"] != "running":
                            return self._send(200, {"continue": False, "reason": job["status"], "controls": []})
                        ref = job.get("consentRef") or {}
                        if ref.get("consentId") in fake.revoked:
                            job["status"] = "cancelled"
                            return self._send(200, {"continue": False, "reason": "consent_revoked", "controls": []})
                        with fake._lock:
                            ctl, fake.controls[job["jobId"]] = fake.controls.get(job["jobId"], []), []
                        return self._send(200, {"continue": True, "controls": ctl, "intervalMs": 2000})
                    if action == "media":
                        ref = job.get("consentRef") or {}
                        if ref.get("consentId") in fake.revoked:
                            return self._err(410, "consent_revoked")
                        data = fake.media.get(job["jobId"], {}).get(q.get("name", ""))
                        if data is None:
                            return self._err(404, "not_found")
                        fake.media_served.append(q["name"])
                        return self._send(200, raw=data, headers={"X-Content-SHA256": hashlib.sha256(data).hexdigest(), "Content-Type": "application/octet-stream"})
                    if action == "ack":
                        fake.acks.append({"jobId": job["jobId"], **body})
                        return self._send(200, {"ok": True})
                    if action == "release":
                        job["status"], job["minerId"] = "queued", None
                        fake.releases.append({"jobId": job["jobId"], **body})
                        return self._send(200, {"ok": True})
                    if action == "result":
                        if job["status"] != "running":
                            return self._err(409, "job_not_running")
                        fake.results.append({"jobId": job["jobId"], "node": node, **body})
                        job["status"] = "submitted"
                        return self._send(200, {"ok": True, "verification": "unverified", "payout": None})
                return self._err(404, "no_route")

        return H

"""Signed HTTP client for Forge's /api/forge/miner/* routes."""

from __future__ import annotations

import hashlib
import json
from pathlib import Path
from typing import Any, Dict, List, Optional
from urllib.parse import quote, urlencode

import httpx

from .identity import NodeIdentity

API = "/api/forge/miner"


class ForgeError(RuntimeError):
    def __init__(self, status: int, code: str, message: str) -> None:
        super().__init__(f"{status} {code}: {message}")
        self.status, self.code = status, code


class MediaIntegrityError(RuntimeError):
    pass


class ForgeClient:
    def __init__(self, base_url: str, identity: NodeIdentity, *, enroll_token: str = "", timeout: float = 10.0, transport: Optional[httpx.BaseTransport] = None) -> None:
        self.base = base_url.rstrip("/")
        self.identity = identity
        self.enroll_token = enroll_token
        self._http = httpx.Client(timeout=timeout, transport=transport)

    def close(self) -> None:
        self._http.close()

    # ---- core --------------------------------------------------------------------------------
    def _request(self, method: str, path: str, body: Any = None, *, query: Optional[Dict[str, str]] = None, extra: Optional[Dict[str, str]] = None, stream: bool = False):
        full = API + path + ("?" + urlencode(query, quote_via=quote, safe="") if query else "")
        raw = b"" if body is None else json.dumps(body, separators=(",", ":")).encode()
        headers = self.identity.sign_request(method, full, raw)
        if body is not None:
            headers["Content-Type"] = "application/json"
        if extra:
            headers.update(extra)
        req = self._http.build_request(method, self.base + full, content=raw if body is not None else None, headers=headers)
        resp = self._http.send(req, stream=stream)
        if resp.status_code >= 400:
            if stream:
                resp.read()
            try:
                err = resp.json().get("error", {})
            except Exception:
                err = {}
            raise ForgeError(resp.status_code, err.get("code", "http_error"), err.get("message", resp.text[:200]))
        return resp

    def _json(self, method: str, path: str, body: Any = None, **kw) -> Optional[dict]:
        r = self._request(method, path, body, **kw)
        return None if r.status_code == 204 or not r.content else r.json()

    # ---- node lifecycle ----------------------------------------------------------------------
    def register(self, label: str) -> dict:
        return self._json("POST", "/nodes/register", {"publicKey": self.identity.public_key_b64, "label": label}, extra={"X-Forge-Enroll-Token": self.enroll_token})

    def me(self) -> dict:
        return self._json("GET", "/nodes/me")["node"]

    def advertise(self, capabilities: dict) -> dict:
        return self._json("PUT", "/nodes/me/capabilities", capabilities)

    def set_queues(self, queues: List[str], adult_opt_in: bool, terms_version: str) -> dict:
        return self._json("PUT", "/nodes/me/queues", {"queues": queues, "adultOptIn": adult_opt_in, "termsVersion": terms_version})

    # ---- jobs --------------------------------------------------------------------------------
    def pull(self, queue: str) -> Optional[dict]:
        return self._json("GET", "/jobs/pull", query={"queue": queue})

    def heartbeat(self, job_id: str, state: str, progress: Optional[int] = None, consent_token: Optional[str] = None) -> dict:
        return self._json("POST", f"/jobs/{job_id}/heartbeat", {"state": state, "progress": progress, "consentToken": consent_token})

    def ack(self, job_id: str, type_: str, *, seq: Optional[int] = None, reason: str = "", wiped: bool = False) -> dict:
        return self._json("POST", f"/jobs/{job_id}/ack", {"type": type_, "seq": seq, "reason": reason, "wiped": wiped})

    def release(self, job_id: str, reason: str) -> dict:
        return self._json("POST", f"/jobs/{job_id}/release", {"reason": reason})

    def submit_result(self, job_id: str, result_hash: str, receipt: dict, signature: str, error: Optional[str] = None) -> dict:
        return self._json("POST", f"/jobs/{job_id}/result", {"resultHash": result_hash, "receipt": receipt, "signature": signature, "error": error})

    def download_media(self, job_id: str, name: str, expected_sha256: str, dest: Path) -> Path:
        """Stream one consented input straight to `dest`, verify sha256, delete on mismatch. Never logs bytes."""
        resp = self._request("GET", f"/jobs/{job_id}/media", query={"name": name}, stream=True)
        h = hashlib.sha256()
        try:
            with open(dest, "wb") as f:
                for chunk in resp.iter_bytes():
                    h.update(chunk)
                    f.write(chunk)
        finally:
            resp.close()
        got = h.hexdigest()
        if got != expected_sha256 or resp.headers.get("X-Content-SHA256", got) != expected_sha256:
            Path(dest).unlink(missing_ok=True)
            raise MediaIntegrityError(f"media {name!r} failed sha256 check")
        return Path(dest)

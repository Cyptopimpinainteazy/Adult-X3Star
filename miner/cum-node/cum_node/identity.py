"""Node identity: Ed25519 keypair. node_id = 'cn_' + sha256(raw public key)[:32].

Request signature (mirrors backend/forge/src/middleware/nodeAuth.js):
    CUMNODE-V1\\n<METHOD>\\n<path incl. query>\\n<timestamp ms>\\n<nonce>\\n<sha256 hex of body>
"""

from __future__ import annotations

import base64
import hashlib
import os
import time
import uuid
from pathlib import Path
from typing import Dict

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey, Ed25519PublicKey


def sha256_hex(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


class NodeIdentity:
    def __init__(self, private_key: Ed25519PrivateKey) -> None:
        self._sk = private_key
        self.public_raw = private_key.public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw)
        self.public_key_b64 = base64.b64encode(self.public_raw).decode()
        self.node_id = "cn_" + sha256_hex(self.public_raw)[:32]

    # ---- persistence -------------------------------------------------------------------------
    @classmethod
    def load_or_create(cls, path: Path) -> "NodeIdentity":
        path = Path(path).expanduser()
        if path.exists():
            sk = serialization.load_pem_private_key(path.read_bytes(), password=None)
            if not isinstance(sk, Ed25519PrivateKey):
                raise ValueError(f"{path} is not an Ed25519 key")
            return cls(sk)
        path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
        sk = Ed25519PrivateKey.generate()
        pem = sk.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption())
        fd = os.open(str(path), os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "wb") as f:
            f.write(pem)
        return cls(sk)

    @classmethod
    def ephemeral(cls) -> "NodeIdentity":
        return cls(Ed25519PrivateKey.generate())

    # ---- signing -----------------------------------------------------------------------------
    def sign(self, data: bytes) -> str:
        return base64.b64encode(self._sk.sign(data)).decode()

    def sign_request(self, method: str, path: str, body: bytes = b"") -> Dict[str, str]:
        ts = str(int(time.time() * 1000))
        nonce = str(uuid.uuid4())
        msg = "\n".join(["CUMNODE-V1", method.upper(), path, ts, nonce, sha256_hex(body or b"")])
        return {"X-Node-Id": self.node_id, "X-Node-Timestamp": ts, "X-Node-Nonce": nonce, "X-Node-Signature": self.sign(msg.encode())}


def verify(public_key_b64: str, data: bytes, signature_b64: str) -> bool:
    try:
        Ed25519PublicKey.from_public_bytes(base64.b64decode(public_key_b64)).verify(base64.b64decode(signature_b64), data)
        return True
    except Exception:
        return False


def request_message(method: str, path: str, ts: str, nonce: str, body: bytes) -> bytes:
    return "\n".join(["CUMNODE-V1", method.upper(), path, ts, nonce, sha256_hex(body or b"")]).encode()

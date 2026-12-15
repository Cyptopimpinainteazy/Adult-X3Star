"""Result integrity: result hash + Ed25519-signed receipt.

resultHash = sha256 over lines "name:sha256:bytes\\n" of every output, sorted by name.
receipt    = canonical JSON (sorted keys, no whitespace, NO FLOATS so JS and Python agree)
             signed with the node key; Forge re-serialises and verifies (routes/miner.js).

A signed receipt proves WHICH node claims WHAT output. It does not prove the work was done
correctly. Payouts must stay disabled until the coordinator verifies work independently
(re-execution / spot checks / redundancy). See docs/architecture/forge-voice.md#miner.
"""

from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Dict, Iterable, List

from .identity import NodeIdentity


@dataclass
class Output:
    name: str
    sha256: str
    bytes: int

    def to_dict(self) -> Dict[str, Any]:
        return {"name": self.name, "sha256": self.sha256, "bytes": self.bytes}


def file_output(path: Path, name: str | None = None) -> Output:
    h = hashlib.sha256()
    n = 0
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
            n += len(chunk)
    return Output(name=name or Path(path).name, sha256=h.hexdigest(), bytes=n)


def bytes_output(name: str, sha256: str, size: int) -> Output:
    return Output(name=name, sha256=sha256, bytes=int(size))


def result_hash(outputs: Iterable[Output]) -> str:
    lines = "".join(f"{o.name}:{o.sha256}:{o.bytes}\n" for o in sorted(outputs, key=lambda o: o.name))
    return hashlib.sha256(lines.encode()).hexdigest()


def _no_floats(v: Any, path: str = "receipt") -> None:
    if isinstance(v, float):
        raise TypeError(f"{path} contains a float; receipts allow str/int/bool/null/list/dict only")
    if isinstance(v, dict):
        for k, x in v.items():
            _no_floats(x, f"{path}.{k}")
    elif isinstance(v, (list, tuple)):
        for i, x in enumerate(v):
            _no_floats(x, f"{path}[{i}]")


def canonical_json(v: Any) -> str:
    _no_floats(v)
    return json.dumps(v, sort_keys=True, separators=(",", ":"), ensure_ascii=False)


def build_receipt(*, job: dict, node_id: str, outputs: List[Output], started_ms: int, finished_ms: int, runner: str, runner_version: str, gpu_name: str | None, dev_mode: bool, error: str | None = None) -> Dict[str, Any]:
    rh = result_hash(outputs)
    return {
        "v": 1,
        "jobId": job["jobId"],
        "nodeId": node_id,
        "kind": job["kind"],
        "queue": job["queue"],
        "resultHash": rh,
        "outputs": [o.to_dict() for o in sorted(outputs, key=lambda o: o.name)],
        "startedAt": int(started_ms),
        "finishedAt": int(finished_ms),
        "runner": runner,
        "runnerVersion": runner_version,
        "gpu": gpu_name,
        "devMode": bool(dev_mode),
        "error": error,
    }


def sign_receipt(identity: NodeIdentity, receipt: Dict[str, Any]) -> str:
    return identity.sign(canonical_json(receipt).encode())

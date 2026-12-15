"""ComfyUI HTTP client + keyframe graph builder from docs/architecture/comfyui/x3star-realtime-morph.workflow.json.

Media never goes through ComfyUI's input/output dirs: the custom nodes X3IdentityImageFromRef /
X3LoadImageFromPath read from the job tmp dir and X3SaveToJobDir writes back into it (shared
tmpfs volume between cum-node and comfyui), so the worker's wipe() removes everything.
"""

from __future__ import annotations

import copy
import json
import re
import struct
import time
import zlib
from pathlib import Path
from typing import Any, Dict, List, Optional

import httpx

from ..context import JobStopped

LIKENESS_NODES = ("20", "21", "22", "23", "31")
REALTIME_NODES = ("40", "41", "42", "43")
_PH = re.compile(r"\$\{([^}]+)\}")


class ComfyUnavailable(RuntimeError):
    pass


class ComfyUIClient:
    def __init__(self, base_url: str, client_id: str, timeout: float = 10.0, transport: Optional[httpx.BaseTransport] = None) -> None:
        self.base = base_url.rstrip("/")
        self.client_id = client_id
        self._http = httpx.Client(timeout=timeout, transport=transport)

    def available(self) -> bool:
        try:
            return self._http.get(self.base + "/system_stats", timeout=2.0).status_code == 200
        except httpx.HTTPError:
            return False

    def submit(self, graph: Dict[str, Any]) -> str:
        r = self._http.post(self.base + "/prompt", json={"prompt": graph, "client_id": self.client_id})
        if r.status_code != 200:
            raise RuntimeError(f"ComfyUI rejected workflow: {r.status_code} {r.text[:300]}")
        d = r.json()
        if d.get("node_errors"):
            raise RuntimeError(f"ComfyUI node errors: {json.dumps(d['node_errors'])[:300]}")
        return d["prompt_id"]

    def wait(self, prompt_id: str, stop, timeout_s: float = 120.0, poll_s: float = 0.25) -> dict:
        deadline = time.monotonic() + timeout_s
        while time.monotonic() < deadline:
            if stop.is_set():
                self.interrupt()
                raise JobStopped("stopped during ComfyUI run")
            r = self._http.get(f"{self.base}/history/{prompt_id}")
            if r.status_code == 200 and prompt_id in (r.json() or {}):
                entry = r.json()[prompt_id]
                status = (entry.get("status") or {}).get("status_str")
                if status == "error":
                    raise RuntimeError("ComfyUI execution error")
                return entry
            stop.wait(poll_s)
        self.interrupt()
        raise TimeoutError("ComfyUI timed out")

    def interrupt(self) -> None:
        try:
            self._http.post(self.base + "/interrupt")
        except httpx.HTTPError:
            pass


# ---- graph building ------------------------------------------------------------------------------
def _lookup(ctx: dict, expr: str) -> Any:
    expr = expr.strip()
    m = re.fullmatch(r"form\.kind\s*==\s*'(\w+)'", expr)
    if m:
        return ctx.get("form", {}).get("kind") == m.group(1)
    default = None
    if "|" in expr:
        expr, default = expr.split("|", 1)
        default = json.loads(default) if re.fullmatch(r"-?\d+(\.\d+)?|true|false|null", default) else default
    cur: Any = ctx
    for part in expr.split("."):
        if isinstance(cur, dict) and part in cur and cur[part] is not None:
            cur = cur[part]
        else:
            return default
    return cur


def _subst(v: Any, ctx: dict) -> Any:
    if isinstance(v, str):
        m = _PH.fullmatch(v)
        if m:
            return _lookup(ctx, m.group(1))
        return _PH.sub(lambda mm: str(_lookup(ctx, mm.group(1))), v)
    if isinstance(v, list):
        return [_subst(x, ctx) for x in v]
    if isinstance(v, dict):
        return {k: _subst(x, ctx) for k, x in v.items()}
    return v


def load_workflow(path: Path) -> Dict[str, Any]:
    with open(path) as f:
        return json.load(f)


def build_keyframe_graph(workflow: Dict[str, Any], *, job: dict, form: dict, ref_paths: List[Path], out_dir: Path, forge_url: str, preview: bool = False, pose_path: Optional[Path] = None) -> Dict[str, Any]:
    """Keyframe tier only: drop realtime + live-frame nodes, feed X3ForgeFormLoader with the saved form,
    bypass the likeness branch for synthetic forms, save into the job dir."""
    g = {k: copy.deepcopy(v) for k, v in workflow.items() if not k.startswith("_")}
    for k in REALTIME_NODES:
        g.pop(k, None)
    for node in g.values():  # strip annotations
        for key in [x for x in node if x.startswith("_")]:
            node.pop(key)
        node["inputs"] = {k: v for k, v in node.get("inputs", {}).items() if not k.startswith("_")}

    # live frame -> still pose source from the job dir (or the custom node's neutral default)
    g["1"] = {"class_type": "X3LoadImageFromPath", "inputs": {"path": str(pose_path) if pose_path else "builtin:neutral_pose_768x1024.png"}}
    ctx = {"job": job, "form": form, "env": {"FORGE_URL": forge_url}}
    g = _subst(g, ctx)

    g["2"]["inputs"]["consent_ref"] = json.dumps(job.get("consentRef")) if job.get("consentRef") else ""
    g["3"]["inputs"].update({"form_id": form.get("formId"), "version": form.get("version"), "form_json": json.dumps(form, sort_keys=True)})
    if form.get("kind") == "likeness":
        if not ref_paths:
            raise ValueError("likeness form without consented reference media")
        g["22"]["inputs"]["paths"] = [str(p) for p in ref_paths]
        image_src = ["31", 0]
    else:
        for k in LIKENESS_NODES:
            g.pop(k, None)
        g["24"]["inputs"]["positive"], g["24"]["inputs"]["negative"] = ["12", 0], ["13", 0]
        g["26"]["inputs"]["model"] = ["11", 0]
        image_src = ["27", 0]
    if preview:
        g["25"]["inputs"].update({"width": 832, "height": 1216})
    g["90"] = {"class_type": "X3SaveToJobDir", "inputs": {"images": image_src, "dir": str(out_dir), "filename": "keyframe.png"}}
    return g


# ---- dev placeholder ----------------------------------------------------------------------------------
def placeholder_png(path: Path, seed: str, size: int = 64) -> Path:
    """Deterministic solid-colour PNG (dev mode when ComfyUI is not running)."""
    c = zlib.crc32(seed.encode())
    rgb = bytes(((c >> 16) & 255, (c >> 8) & 255, c & 255))
    raw = b"".join(b"\x00" + rgb * size for _ in range(size))

    def chunk(t: bytes, d: bytes) -> bytes:
        return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)

    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b"")
    Path(path).write_bytes(png)
    return Path(path)

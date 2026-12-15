"""cum-node CLI: probe | register | run."""

from __future__ import annotations

import argparse
import json
import signal
import sys

from . import __version__
from .config import load_config
from .forge_client import ForgeClient, ForgeError
from .identity import NodeIdentity
from .logsafe import setup_logging
from .probe import describe, meets, probe
from .runners import known_kinds

# Display only; Forge sends the authoritative minimums on every job (backend/forge/src/jobs/queue.js).
GPU_REQUIREMENTS = {
    "morph.keyframe": {"min_vram_gb": 12, "min_compute_capability": "8.6"},
    "forge.preview": {"min_vram_gb": 12, "min_compute_capability": "8.6"},
    "morph.stream": {"min_vram_gb": 16, "min_compute_capability": "8.6"},
    "voice.enroll": {"min_vram_gb": 6, "min_compute_capability": "7.5"},
    "voice.stream": {"min_vram_gb": 8, "min_compute_capability": "7.5"},
}


def _bootstrap(args):
    cfg = load_config(args.config)
    log = setup_logging(args.log_level)
    identity = NodeIdentity.load_or_create(cfg.key_path)
    client = ForgeClient(cfg.forge_url, identity, enroll_token=cfg.enroll_token)
    return cfg, log, identity, client


def cmd_probe(args) -> int:
    cfg = load_config(args.config)
    caps = probe(dev_mode=cfg.dev_mode)
    out = {"version": __version__, **describe(caps), "runners": known_kinds(), "eligible": {k: meets(caps, r) for k, r in GPU_REQUIREMENTS.items()}, "queues": cfg.active_queues, "adult_opt_in": cfg.adult_opt_in}
    print(json.dumps(out, indent=2))
    return 0


def cmd_register(args) -> int:
    from .worker import Worker

    cfg, log, identity, client = _bootstrap(args)
    try:
        reg = Worker(cfg, identity, client, probe(dev_mode=cfg.dev_mode), log).startup()
    except ForgeError as e:
        print(f"register failed: {e}", file=sys.stderr)
        return 2
    print(json.dumps({"node_id": identity.node_id, "public_key": identity.public_key_b64, "queues": cfg.active_queues, "forge": reg}, indent=2))
    return 0


def cmd_run(args) -> int:
    from .worker import Worker

    cfg, log, identity, client = _bootstrap(args)
    w = Worker(cfg, identity, client, probe(dev_mode=cfg.dev_mode), log)
    w.startup()
    for sig in (signal.SIGTERM, signal.SIGINT):
        signal.signal(sig, lambda *_: w.stop("shutdown"))  # stop current job: cancel + wipe + ack
    log.info("cum-node %s running as %s on %s", __version__, identity.node_id, ", ".join(w.queues) or "(no queues)")
    if args.once:
        print(w.run_once() or "no job")
    else:
        w.run_forever()
    return 0


def main(argv=None) -> int:
    p = argparse.ArgumentParser(prog="cum-node", description="Cum Node miner worker")
    p.add_argument("--config", help="TOML config path (or CUM_NODE_CONFIG)")
    p.add_argument("--log-level", default="INFO")
    sub = p.add_subparsers(dest="cmd", required=True)
    sub.add_parser("probe", help="print GPU capabilities and which job kinds this node can run").set_defaults(fn=cmd_probe)
    sub.add_parser("register", help="create/load the node key, register with Forge, advertise, set queues").set_defaults(fn=cmd_register)
    r = sub.add_parser("run", help="run the worker loop")
    r.add_argument("--once", action="store_true", help="pull and run at most one job")
    r.set_defaults(fn=cmd_run)
    args = p.parse_args(argv)
    return args.fn(args)

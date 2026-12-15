# cum-node: Cum Node miner worker (adult queues, opt-in)

Executes Prompt Forge / voice jobs from Forge's `adult.*` queues on consumer GPUs. Design, sequence diagram and
security notes: [`docs/architecture/forge-voice.md` §11](../../docs/architecture/forge-voice.md#11-cum-node-miner).

```bash
cd miner/cum-node
python -m venv .venv && . .venv/bin/activate
pip install -e ".[dev]" && pip install -r ../../services/voice/requirements.txt
cp cum-node.example.toml cum-node.toml && cp .env.example .env   # edit: forge url, enroll token, opt-in

cum-node probe                 # GPU / VRAM / which job kinds this node can run
cum-node register              # creates the Ed25519 node key, registers, advertises, sets queues
cum-node run                   # worker loop  (--once: one job)

python -m pytest -q            # unit + fake-Forge tests; e2e runs if backend/forge has node_modules
```

- **Opt-in:** adult queues are pulled only with `adult.opt_in = true` **and** the current `terms_version`.
- **Identity:** `node_id = cn_<sha256(pubkey)[:32]>`; every Forge call is Ed25519-signed (no shared secret after enrollment).
- **Ephemeral media:** per-job `work/jobs/<jobId>/` (0700), sha256-verified downloads, wiped on finish, cancel, revocation or crash, swept at startup. Mount it on tmpfs.
- **Receipts:** results carry a `resultHash` + signed receipt; Forge stores them **unverified**. There is no payout code. Payouts stay off until the coordinator verifies work independently.
- **Docker:** `docker build -f miner/cum-node/Dockerfile -t x3star/cum-node .` (from repo root); dev stack in `docker-compose.dev.yml`.

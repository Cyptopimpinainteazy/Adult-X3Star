# Prompt Forge + Voice: Architecture (v0.1)

**Status:** skeleton, on branch `feat/forge-voice-skeleton` (based on `main`)
**Scope:** Prompt Forge character forms, the real-time morph pipeline integration point, and voice cloning/morph on Cum Node miners.

## 1. Principles

1. **The marketplace surface stays clean.** The DePIN compute marketplace (job market, node onboarding, payouts, the public site) has no adult routes, no adult job kinds and no adult UI. Prompt Forge and voice are separate services with their own process, port, DB file, job queues and feature flag. They are never mounted into the marketplace server.
2. **Adult features are explicit opt-in, in three layers:**
   - Platform: `FORGE_ADULT_ENABLED=1`. With the flag off, both services refuse to start.
   - Creator: 18+ identity verification (KYC/age vendor; we keep only the vendor reference and an `over18` boolean), then an explicit, versioned opt-in (`POST /api/forge/opt-in`).
   - Miner: a node operator opts in to the `adult.*` queues separately and runs them in a separate worker container.
3. **Real-person likeness and voice cloning are for the verified uploader only.** Nobody can create a form from someone else's face or voice. There is **no celebrity or third-party likeness path at all**: no endpoint, no flag, no admin override. (See §4.)
4. **Open-source models that run on consumer GPUs.** InstantID, ReActor-style face swap, ControlNet and LivePortrait for video; XTTS-v2 (primary) and Fish Speech (alternative) for voice. Check the licences before you take money for it (see §9).
5. **No raw biometrics leave the private store.** Pinned metadata (IPFS/Arweave) holds only hashes and pointers. Raw photos and audio are hashed, verified, and held only in an encrypted private store keyed by wallet. They are purged when consent is revoked.

## 2. Folder structure

```
Adult-X3Star/
├── backend/                         # existing (main): postback + CB proxy scripts, untouched
│   ├── postback-webhook.js
│   ├── cb-proxy-example.js
│   └── forge/                       # NEW: Prompt Forge service (adult, isolated package)
│       ├── package.json             # own deps (express 5, multer); Node >= 22.13 (node:sqlite)
│       ├── server.js                # own process/port (3010); refuses to boot unless FORGE_ADULT_ENABLED=1
│       ├── .env.example
│       ├── db/schema.sql            # node:sqlite schema, separate file data/forge.db
│       ├── openapi/forge.openapi.yaml
│       ├── schemas/                 # JSON Schema (2020-12): canonical data model
│       │   ├── forge-form.schema.json
│       │   ├── likeness-consent.schema.json
│       │   ├── voice-consent.schema.json
│       │   └── miner-job.schema.json
│       ├── src/
│       │   ├── app.js               # express app factory (all deps injectable)
│       │   ├── config.js  db.js  repo.js  errors.js  uploads.js  types.js
│       │   ├── middleware/
│       │   │   ├── walletAuth.js    # EIP-191 signature auth + single-use nonces; internal token auth
│       │   │   └── adultGate.js     # flag + 18+ + opt-in
│       │   ├── consent/
│       │   │   ├── consentCheck.js  # THE consent check (routes, sessions, miners)
│       │   │   ├── verification.js  # identity / face-match / voice-match interfaces (501 until wired)
│       │   │   ├── promptPolicy.js  # rejects minor-coded and real-person prompts
│       │   │   └── revoke.js        # revocation/takedown cascade
│       │   ├── forms/validate.js    # BodyMorph + pipeline validation
│       │   ├── jobs/queue.js        # adult.* miner queues, GPU presets, consent tokens
│       │   ├── pinning/metadata.js  # soulbound-style metadata builder (no biometrics, asserted)
│       │   ├── clients/voiceClient.js  # JS client for services/voice
│       │   ├── middleware/nodeAuth.js  # Ed25519 node request signatures + canonical JSON receipts
│       │   └── routes/              # identity, consent, forms, sessions, internal, takedown, miner
│       └── test/                    # node:test: forge.test.js, miner.test.js (real server, :memory: DB)
├── services/
│   └── voice/                       # NEW: Python FastAPI voice service (adult, isolated)
│       ├── pyproject.toml  requirements.txt
│       ├── voice_service/
│       │   ├── main.py              # REST enroll + WebSocket streaming + tips + revoke
│       │   ├── config.py  schemas.py  store.py
│       │   ├── adapters/            # base.py (interface), xtts.py, fish_speech.py, dev_tone.py, registry.py
│       │   ├── morph.py             # MorphParams (pitch/accent/intensity) + TipTriggerHandler
│       │   ├── sync.py              # AVClock + SyncHooks (A/V timestamps, drift correction)
│       │   ├── consent.py           # Forge consent client (fail closed) + VoiceMatcher interface
│       │   └── jobs.py              # miner job contract + GPU check + worker loop skeleton
│       └── tests/test_voice_api.py
├── miner/
│   └── cum-node/                    # Cum Node miner worker (Python package, adult.* queues, opt-in), §11
│       ├── pyproject.toml  Dockerfile  docker-compose.dev.yml  .env.example  cum-node.example.toml
│       ├── cum_node/
│       │   ├── cli.py               # cum-node probe | register | run
│       │   ├── config.py            # TOML + env; adult queues off by default
│       │   ├── identity.py          # Ed25519 node key, signed requests
│       │   ├── forge_client.py      # /api/forge/miner/* client (signed), sha256-verified media download
│       │   ├── probe.py             # nvidia-smi → torch → CPU/dev fallback; GPU gate
│       │   ├── worker.py  heartbeat.py  context.py
│       │   ├── media.py             # per-job tmp dirs, wipe, startup sweep
│       │   ├── receipt.py           # result hash + signed receipt (no payouts)
│       │   ├── logsafe.py           # log redaction
│       │   └── runners/             # base, morph (keyframe + LivePortrait stream), preview, voice, comfyui, frameclock
│       └── tests/                   # fake-Forge tests + e2e against the real Forge (dev stubs)
└── docs/architecture/
    ├── forge-voice.md               # this file
    └── comfyui/x3star-realtime-morph.workflow.json
```

**On the platform (PR #1, `feature/x3star-platform`, now merged into `main`):** the full platform (Node 22, Express 5, `node:sqlite`, `ws`, `node:test`, `server/`, `shared/`, `test/`) is on `main`, and this branch is rebased onto it. Forge copies its conventions: `'use strict'` CommonJS, `node:` imports, an `HttpError(status, code, message)` → `{ error: { code, message } }` error shape, `node:sqlite` with the same `PRAGMA`s, multer uploads with magic-byte checks, and `node:test` tests against a real server on a random port. Forge stays a sibling package under `backend/forge/` with its own `package.json` and DB file; the root `npm test` (`test/*.test.js`) does not pick up its tests, and its ports (3010 Forge, 8090 voice) do not clash with the platform's `PORT=8080`. The only integration points are (a) a reverse-proxy route `/api/forge/*` → `:3010`, enabled only when the flag is on (not wired yet), and (b) optional SSO, where the platform session asks the creator to link a wallet. Forge never imports `server/*`, and `server/index.js` never mounts Forge.

## 3. Data model

Canonical JSON Schemas are in `backend/forge/schemas/`, and the SQL is in `backend/forge/db/schema.sql`.

| Entity | Key fields | Notes |
|---|---|---|
| `CreatorProfile` | wallet, identityVerificationId, ageVerified, adultOptInAt | 18+ and opt-in gate |
| `LikenessConsent` | wallet, identityVerificationId, ageVerified=true, livenessCaptureHash, referenceSetHash, referencePhotoHashes[5..20], matchScore, matchModel, consentTextVersion, consentedAt, revokedAt, status | own face only |
| `VoiceConsent` | wallet, identityVerificationId, ageVerified=true, livenessPhrase, livenessCaptureHash, referenceClipHash, matchScore, consentTextVersion, consentedAt, revokedAt, status | own voice only |
| `ForgeForm` (+ `form_versions`) | ownerWallet, kind `synthetic`/`likeness`, source `prompt`/`photos`, prompt, morph (BodyMorph), pipeline, likenessConsentId, voiceConsentId, voiceProfileId, referenceSetHash, status, pinned {metadataHash, ipfsCid, arweaveTx} | every save creates an immutable version. DB CHECK: `kind='synthetic' OR likeness_consent_id IS NOT NULL` |
| `MorphSession` | form_id, form_version, job_id, status | mid-stream switching |
| `MinerJob` | queue (`adult.*`), kind, gpu {min_vram_gb, min_compute_capability, cuda}, consentRef {consentId, kind, HMAC token, expiresAt}, inputs, deadline | separate from the marketplace queue |
| `Takedown` | form_id/consent_id, reason, action | public intake |

`BodyMorph`: `bust/hips/glutes/waist/height/muscle` sliders (-1..1), `skinTone`, `skinTexture`, `species` (human/alien/demon/elf/android/custom), `extraLimbs` (0–4), `features[]` (horns, tail, wings, glowing_eyes, …).

## 4. Consent model (hard requirement)

```
wallet ──sign──▶ /identity/verify (KYC/age vendor, 18+) ──▶ /opt-in (versioned terms)
                                    │
           ┌────────────────────────┴─────────────────────────┐
  /consent/likeness                                   /consent/voice/challenge → phrase
  liveness selfie + 5-20 photos                       /consent/voice: spoken phrase + ~6 s clip
  FaceMatcher: live && every photo ≥ threshold        VoiceMatcher: live && phrase ASR match && speaker ≥ threshold
           │                                                   │
     LikenessConsent (lc_…)                               VoiceConsent (vc_…)
```

- **Who can consent:** only the wallet holder, about their own face or voice. The liveness capture proves a live person is present and matches the uploaded media, and the identity check proves that person is 18+. A consent belongs to exactly one wallet, and `consentCheck` rejects use by any other wallet (`consent_not_owner`).
- **No third-party/celebrity path.** No API accepts a third party's media together with someone else's consent. Text prompts are screened (`promptPolicy.js`): prompts that name or describe a real or famous person are rejected (`prompt_real_person`), and so are minor-coded prompts (`prompt_minor`). The regex floor is backed by TODOs for NER and public-figure detection on prompts and for age estimation and public-figure face-index checks on every generated preview.
- **Where it is checked:** every route that ingests a face photo or voice clip (`/consent/*`, `/forms/from-photos`); every load, save, mint, voice attach and session or switch of a likeness/voice form; the voice service on enroll, on session create and on every utterance (fail closed if Forge is unreachable); and every miner job at pull time and on every heartbeat (≥ every 2 s). The voice service accepts an enrollment clip only if its sha256 equals the clip Forge verified (`clip_not_consented` otherwise). New photos for a likeness form require a fresh liveness selfie match.
- **Revocation and takedown.** `POST /consent/:id/revoke` (owner) or `/internal/moderation/consent/:id/revoke` (T&S) sets the consent to revoked, revokes every form using it, cancels queued and running jobs, kills live morph sessions, makes the voice service purge embeddings and close sockets (WS close 4403), and purges the encrypted biometric store. Miners see `continue:false` on their next heartbeat. The public `POST /takedown` needs no wallet: a likeness or voice form, or anything reported as `minor_depicted`, is **suspended immediately** pending review.
- **Non-likeness forms** (fully synthetic characters, body morphs, fantasy/alien features, extra limbs) need only the 18+ creator check and the adult opt-in.

Verifier stubs (`verification.js`) return **HTTP 501** until real providers are wired, so nothing "passes" by accident. `FORGE_DEV_STUBS=1` enables fake verifiers for local development only.

## 5. Soulbound-style metadata

`buildFormMetadata()` produces `x3star.forge.form/1` with `ownerWallet`, `transferable:false`, kind/source/prompt/morph/pipeline, and for likeness or voice only `{consentId, referenceSetHash}` / `{consentId, voiceProfileId}`. It asserts that no biometric keys are present. `POST /forms/:id/mint` pins the metadata to IPFS and Arweave and returns `tokenURI` (`ar://…`). An optional ERC-5192 (minimal soulbound) token can point at it. Arweave is permanent, so revocation acts on our index and on the consent-check endpoint (`revocationCheck` in the metadata), and loaders must call that check. This is also why the metadata never carries images, audio or embeddings. Reads are wallet-gated: every Forge route requires an EIP-191 signature over a single-use nonce message.

## 6. Real-time morph pipeline + Forge integration point

The full skeleton is in `comfyui/x3star-realtime-morph.workflow.json`. It has two tiers, because per-frame SDXL is not real-time on consumer cards:

1. **Keyframe tier** (on session start and on every mid-stream switch, about 1–3 s on a 4090):
   `X3ConsentGate → X3ForgeFormLoader (formId, version) → X3MorphPromptBuilder → SDXL + Lightning-4step → ControlNet (DWPose + Depth from the live frame) → [likeness only: InstantID (owner's consented reference) → ReActor identity lock] → keyframe avatar`.
2. **Real-time tier** (per frame, 15–30 fps @512px): `LivePortrait(source = keyframe, driving = live webcam frame) → X3StreamFrameOut (pts on the session clock)`.

**Integration point:** `X3ForgeFormLoader` is the only node that knows about Forge. It receives `job.inputs.{formId, version}` and the `consentRef` from the `morph.stream` job, loads the form (morph, prompt, pipeline, identity ref) and emits typed outputs. **Mid-stream switch:** `POST /sessions/:id/switch` → consent-checked → a control message `{type:'switch_form', formId, version, morph, transitionMs}` is queued for the job. The miner reads it on its next heartbeat, regenerates the keyframe tier and crossfades over `transitionMs`, while LivePortrait keeps driving the old keyframe until the new one is ready.

## 7. Voice pipeline

- **Engines:** `VoiceAdapter` interface (`load`, `clone_embedding(~6 s clip)`, async `stream(text, embedding, morph)`). `XTTSv2Adapter` is primary (24 kHz, streaming with first chunk in about 150–250 ms, 6–8 GB VRAM). `FishSpeechAdapter` is the alternative. `DevToneAdapter` exercises the API without a GPU. Weight loading is a TODO, so these engines return 501 for now.
- **API:** `POST /v1/voices/enroll` (REST, internal token, consent + clip-hash check), `POST /v1/sessions`, `POST /v1/sessions/:id/tip`, `WS /v1/stream/:id` (JSON `chunk` header + one binary pcm16 frame per chunk), `POST /v1/internal/revoke`, `GET /v1/jobs/contract`.
- **Tip-triggered morphs:** `TipTriggerHandler` maps tip amount and preset to time-boxed overlays (chipmunk, deep, whisper, intense, british, french, …) on the creator's base `MorphParams {pitch_semitones, accent, intensity, rate}`. The creator chooses which presets are enabled. Pitch and intensity are applied as DSP per chunk (TODO: formant-preserving shift). Accent is passed to the engine as a conditioning hint.
- **A/V sync:** both streams use one session clock (`session_pts_ms`). `AVClock.begin_utterance(pts_ms)` lands a line on a target video pts, `stamp()` gives every chunk a pts, and the video worker reports `{audio_pts_ms, video_pts_ms}` so drift beyond 80 ms is corrected gradually. `SyncHooks` fans stamped chunks out to the lip-sync driver (LivePortrait / audio2face).
- **Miners:** jobs `voice.enroll` (≥6 GB, CC 7.5) and `voice.stream` (≥8 GB, CC 7.5) on `adult.voice.v1`. The worker refuses jobs it can't meet or that lack a voice `consentRef`, sends a heartbeat every 2 s, stops on `continue:false`, and persists nothing.

## 8. Miner job contract

The schema is `backend/forge/schemas/miner-job.schema.json`. All miner routes live under `/api/forge/miner/*` and are Ed25519-signed per node (§11): register, advertise capabilities, opt in to queues, pull, heartbeat (`{continue, controls[]}`), media, release, ack, and result.

| kind | queue | min VRAM | min CC | typical card |
|---|---|---|---|---|
| forge.preview | adult.forge-preview.v1 | 12 GB | 8.6 | RTX 3060 12GB / 4070 |
| morph.keyframe | adult.morph.v1 | 12 GB | 8.6 | RTX 3060 12GB / 4070 |
| morph.stream | adult.morph.v1 | 16 GB | 8.6 | RTX 4080 / 4090 / 3090 |
| voice.enroll | adult.voice.v1 | 6 GB | 7.5 | RTX 2060+ |
| voice.stream | adult.voice.v1 | 8 GB | 7.5 | RTX 3060+ |

Production transport: Redis Streams or NATS JetStream with one stream per queue. Miners already authenticate with per-node Ed25519 keys.

## 9. Licensing flags (read before production)

- **XTTS-v2** weights use the Coqui Public Model License, which is **non-commercial**, and Coqui no longer sells commercial licences. **Fish Speech** weights have been released under CC-BY-NC-SA. Commercially usable cloning alternatives to evaluate behind the same `VoiceAdapter` interface include OpenVoice V2 (MIT) and Chatterbox (MIT).
- The **InsightFace** models used by InstantID (antelopev2) and ReActor (inswapper_128) are licensed for non-commercial research. A commercial licence or a substitute is needed.
- Pick SDXL checkpoints and LoRAs whose licences cover your use.

## 10. Next steps

1. Wire real verifiers (KYC/age vendor, InsightFace + passive liveness, ECAPA-TDNN + ASR phrase check) and the encrypted biometric store (S3/R2 + KMS).
2. Build `comfyui-x3-nodes` (`X3ForgeFormLoader`, `X3ConsentGate`, `X3StreamFrameIn/Out`, `X3MorphPromptBuilder`, `X3IdentityImageFromRef`, `X3LoadImageFromPath`, `X3SaveToJobDir`). The `miner/cum-node` worker (§11) is ready to drive them.
3. Load XTTS-v2 weights in the adapter (or a commercially licensed engine) and measure first-chunk latency on a 3060 and a 4090.
4. IPFS/Arweave pinner (web3.storage/Pinata + Irys), plus an optional ERC-5192 contract.
5. Move the queue to Redis Streams or NATS, rate-limit `/takedown`, and add a T&S review UI.
6. Build an independent work verifier (§11.6) before any payout code exists.

## 11. Cum Node miner

`miner/cum-node/` is a Python package (`cum-node probe | register | run`) that executes the jobs above.

### 11.1 Why Python, not Rust

Every heavy component the worker drives is Python-native: ComfyUI and its custom nodes, LivePortrait, InstantID and InsightFace, and XTTS-v2 and Fish Speech (`services/voice` adapters run in-process). A Rust worker would just shell out to the same Python processes and add an FFI/IPC layer, while the hot loops already run in CUDA kernels. The worker's own logic (signed HTTP, heartbeats, file hygiene) is I/O-bound. If a lean supervisor is wanted later, write a small Rust binary that owns the key, the heartbeat and the wipe, and spawns this package per job. The wire protocol below is language-neutral.

### 11.2 Relation to x3-compute

This package has no dependency on `x3-compute`: that repo doesn't build yet, and its payout path has an open security blocker (issue #2). To plug into its `gpu-swarm` job API later, add a transport adapter that maps a gpu-swarm lease to the `MinerJob` contract (`miner-job.schema.json`) and maps our receipts back. Runners, media hygiene, consent heartbeats and receipts stay unchanged. Until #2 is fixed and the verifier in §11.6 exists, no x3-compute payout path may consume these receipts.

### 11.3 Identity, opt-in, isolation

- **Node identity:** an Ed25519 keypair (PEM, mode 0600) created on first `register`, with `node_id = cn_<sha256(pubkey)[:32]>`. Registration needs the operator **enrollment token** plus a signature proving possession of the key. After that, every request is signed over `CUMNODE-V1\n<METHOD>\n<path?query>\n<ts>\n<nonce>\n<sha256(body)>`, with a ±60 s window and single-use nonces. There is no shared secret on the wire after enrollment.
- **Adult opt-in is separate and off by default.** The node pulls `adult.*` only when `adult.opt_in = true` and `terms_version` matches the coordinator's adult node operator terms. Forge enforces this too (`PUT /miner/nodes/me/queues` → 403 `adult_opt_in_required`; pull → 403 `queue_not_opted_in`). Forge serves only `adult.*` queues. Marketplace compute uses a different coordinator, queue and container.
- **GPU gate on both sides.** Forge assigns a job only if the advertised `vram_gb` and compute capability meet the job's `gpu` minimums and the node runs that kind. The worker re-checks against its own probe (nvidia-smi → torch → CPU) and `release`s anything it can't run. Dev nodes (`dev:true`, CPU) pass only when Forge runs with `FORGE_DEV_STUBS=1`.

### 11.4 Job execution

```mermaid
sequenceDiagram
    autonumber
    participant N as cum-node
    participant F as Forge (/api/forge/miner)
    participant C as ComfyUI (local)
    participant V as voice_service (in-process)
    N->>N: startup: sweep work/jobs/*, load/create Ed25519 key, probe GPU
    N->>F: POST nodes/register (enroll token + signed proof)
    N->>F: PUT nodes/me/capabilities {gpu, runners}
    N->>F: PUT nodes/me/queues {adult.*, adultOptIn, termsVersion}
    loop poll
        N->>F: GET jobs/pull?queue=adult.morph.v1 (signed)
        F-->>N: MinerJob {gpu, consentRef, inputs.media[name, sha256]}
    end
    N->>N: local gate (VRAM / CC / runner / consentRef) else POST release
    par heartbeat <= 2 s
        loop every <= 2 s
            N->>F: POST jobs/{id}/heartbeat
            F->>F: re-check every consent on the job
            F-->>N: {continue, controls[switch_form|end|cancel|say|tip]}
        end
    and run
        N->>F: GET jobs/{id}/media?name=... (signed, consent re-checked)
        F-->>N: bytes + X-Content-SHA256 → work/jobs/{id}/in (verified)
        N->>C: POST /prompt (keyframe graph, X3ForgeFormLoader ← saved form)
        C-->>N: keyframe.png in job dir (X3SaveToJobDir)
        N->>N: LivePortrait loop on FrameClock (session_pts_ms)
        N->>V: (voice jobs) clone_embedding + stream, AVClock stamps
    end
    alt switch_form control
        N->>C: regenerate keyframe for the new form (background)
        N->>N: crossfade over transitionMs
        N->>F: POST jobs/{id}/ack {type: control, seq}
    else continue=false (consent revoked / takedown / cancel) or 3 missed beats
        N->>C: POST /interrupt
        N->>N: wipe work/jobs/{id} (zero-fill + rm)
        N->>F: POST jobs/{id}/ack {type: stopped, wiped: true}
    else finished / end control
        N->>N: resultHash + Ed25519-signed receipt
        N->>F: POST jobs/{id}/result
        F-->>N: {verification: unverified, payout: null}
        N->>N: wipe work/jobs/{id}
    end
```

- **Runners** are pluggable (`cum_node/runners`, `register_runner(kind, factory)`):
  - `forge.preview` and `morph.keyframe` build the keyframe tier from the workflow JSON (realtime nodes dropped, likeness branch bypassed for synthetic forms, `X3ForgeFormLoader` fed the saved form, consented reference paths passed to `X3IdentityImageFromRef`) and submit it to the local ComfyUI HTTP API (`/prompt`, `/history`, `/interrupt`). In dev mode, when ComfyUI is down, they write a placeholder PNG.
  - `morph.stream` runs the LivePortrait loop on a `FrameClock` with frame hooks for sink and A/V sync. On a switch it regenerates the keyframe and crossfades.
  - `voice.enroll` and `voice.stream` run `services/voice` adapters in-process: clip → embedding in memory → streaming synthesis with tip morphs and `AVClock` stamps.
- **Stopping:** the heartbeat thread calls `request_stop`, which runs the runner's `cancel` (ComfyUI interrupt), wipes the job dir and acks `{stopped, wiped}`. Revocation-to-ack latency is measured in tests: under 2.5 s with the 2 s cap, and well under 1 s at the 0.2–0.3 s test interval. Missed heartbeats fail closed (`heartbeat_lost`), and fatal auth or not-found responses stop the job too.

### 11.5 Ephemeral media

Inputs are streamed into `work/jobs/<jobId>/in/` (mode 0700), sha256-checked against the job's input list and Forge's `X-Content-SHA256` header, and never logged (`logsafe` redacts base64 and store keys). Private store keys never leave Forge: the job lists `{name, sha256}` and the bytes come from the signed media route, which re-checks consent on every fetch. The directory is zero-filled and removed on success, failure, stop, or crash (`finally:`), and swept at startup (kill -9 / power loss). Production should mount `work/jobs` on tmpfs; the compose file shares a RAM-backed volume with ComfyUI so custom nodes read and write only inside the job dir. Embeddings are never uploaded or cached across jobs.

### 11.6 Result integrity and payouts

`resultHash = sha256(sorted "name:sha256:bytes\n" over outputs)`. The receipt (job, node, kind, queue, outputs, timings, runner, GPU, devMode, error) is canonical JSON (sorted keys, no whitespace, **no floats**, so JS and Python serialise byte-identically; a test checks this against Forge's `canonicalJson`) and is signed with the node key. Forge verifies the signature and the job/node/hash binding, rejects results for jobs that aren't running or whose consent was revoked, and stores receipts as **`unverified`**.

**Payouts stay disabled.** A signed receipt proves *who claims what*, not that the work was done correctly. Paying on self-reported receipts is the known pitfall tracked as x3-compute issue #2. Before any payout code exists, the coordinator must verify work independently: deterministic re-execution of sampled keyframe jobs (fixed seed), redundant assignment for a fraction of jobs, perceptual-hash checks of stream samples, and stake/slashing for mismatches. This repo contains no payout code.

### 11.7 Still stubbed

LivePortrait weights and pixel crossfade, webcam ingest and frame or audio sinks (session relay), the `comfyui-x3-nodes` custom nodes, preview upload to the private store (presigned PUT), XTTS-v2 and Fish Speech weights, the production encrypted store (Forge dev mode uses an in-memory store), a stale-job reaper for nodes that stop heartbeating, and the independent verifier. Forge has no route that enqueues `voice.enroll` or `morph.keyframe` yet; the runners are ready for them.

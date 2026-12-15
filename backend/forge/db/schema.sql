-- Prompt Forge schema (node:sqlite, matches server/db.js style on main).
-- Kept in a SEPARATE database file (DATA_DIR/forge.db) from the marketplace DB: technical isolation.
-- Times are ms epoch INTEGERs. JSON columns are TEXT. No raw biometrics are ever stored here:
-- only sha256 hashes and keys into the encrypted private object store.

CREATE TABLE IF NOT EXISTS creator_profiles (
  wallet                   TEXT PRIMARY KEY,             -- lowercase 0x address
  identity_verification_id TEXT,                         -- KYC/age vendor reference (no ID docs stored)
  age_verified             INTEGER NOT NULL DEFAULT 0,   -- 18+ confirmed
  age_verified_at          INTEGER,
  adult_opt_in_at          INTEGER,                      -- explicit adult-features opt-in
  opt_in_terms_version     TEXT,
  created_at               INTEGER NOT NULL
);

-- Real-person likeness: ONLY the verified uploader's own face. No third-party/celebrity path exists.
CREATE TABLE IF NOT EXISTS likeness_consents (
  id                       TEXT PRIMARY KEY,             -- lc_<uuid>
  wallet                   TEXT NOT NULL REFERENCES creator_profiles(wallet),
  identity_verification_id TEXT NOT NULL,
  age_verified             INTEGER NOT NULL CHECK (age_verified = 1),
  liveness_method          TEXT NOT NULL DEFAULT 'selfie_liveness' CHECK (liveness_method IN ('selfie_liveness')),
  liveness_capture_hash    TEXT NOT NULL,                -- sha256 of liveness selfie
  liveness_capture_key     TEXT,                         -- encrypted private store key (TODO)
  reference_set_hash       TEXT NOT NULL,                -- sha256 over sorted photo sha256s
  reference_photo_hashes   TEXT NOT NULL DEFAULT '[]',   -- JSON array of sha256
  match_score              REAL NOT NULL,                -- min face-match score selfie vs photos
  match_model              TEXT NOT NULL,
  consent_text_version     TEXT NOT NULL,
  consented_at             INTEGER NOT NULL,
  revoked_at               INTEGER,
  revoke_reason            TEXT,
  status                   TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','revoked'))
);
CREATE INDEX IF NOT EXISTS idx_lc_wallet ON likeness_consents(wallet);

-- Voice cloning: ONLY the verified uploader's own voice, proven by a spoken liveness phrase.
CREATE TABLE IF NOT EXISTS voice_consents (
  id                       TEXT PRIMARY KEY,             -- vc_<uuid>
  wallet                   TEXT NOT NULL REFERENCES creator_profiles(wallet),
  identity_verification_id TEXT NOT NULL,
  age_verified             INTEGER NOT NULL CHECK (age_verified = 1),
  liveness_method          TEXT NOT NULL DEFAULT 'spoken_phrase' CHECK (liveness_method IN ('spoken_phrase')),
  liveness_phrase          TEXT NOT NULL,
  liveness_capture_hash    TEXT NOT NULL,
  reference_clip_hash      TEXT NOT NULL,                -- sha256 of ~6 s enrollment clip
  reference_clip_key       TEXT,                         -- encrypted private store key (served only to assigned miners)
  match_score              REAL NOT NULL,
  match_model              TEXT NOT NULL,
  consent_text_version     TEXT NOT NULL,
  consented_at             INTEGER NOT NULL,
  revoked_at               INTEGER,
  revoke_reason            TEXT,
  status                   TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','revoked'))
);
CREATE INDEX IF NOT EXISTS idx_vc_wallet ON voice_consents(wallet);

CREATE TABLE IF NOT EXISTS liveness_challenges (
  wallet      TEXT PRIMARY KEY,
  phrase      TEXT NOT NULL,
  expires_at  INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS forms (
  id                  TEXT PRIMARY KEY,                  -- ff_<uuid>
  owner_wallet        TEXT NOT NULL REFERENCES creator_profiles(wallet),
  current_version     INTEGER NOT NULL DEFAULT 1,
  kind                TEXT NOT NULL CHECK (kind IN ('synthetic','likeness')),
  likeness_consent_id TEXT REFERENCES likeness_consents(id),
  voice_consent_id    TEXT REFERENCES voice_consents(id),
  status              TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','suspended','revoked')),
  created_at          INTEGER NOT NULL,
  updated_at          INTEGER NOT NULL,
  CHECK (kind = 'synthetic' OR likeness_consent_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS idx_forms_owner ON forms(owner_wallet);
CREATE INDEX IF NOT EXISTS idx_forms_lc ON forms(likeness_consent_id);
CREATE INDEX IF NOT EXISTS idx_forms_vc ON forms(voice_consent_id);

-- Every save is an immutable version row.
CREATE TABLE IF NOT EXISTS form_versions (
  form_id                TEXT NOT NULL REFERENCES forms(id) ON DELETE CASCADE,
  version                INTEGER NOT NULL,
  name                   TEXT NOT NULL,
  source                 TEXT NOT NULL CHECK (source IN ('prompt','photos')),
  prompt                 TEXT,
  negative_prompt        TEXT,
  morph                  TEXT NOT NULL DEFAULT '{}',     -- JSON BodyMorph
  pipeline               TEXT NOT NULL DEFAULT '{}',     -- JSON {workflow, instantIdWeight, controlnet[], seed}
  voice_profile_id       TEXT,
  reference_set_hash     TEXT,
  identity_embedding_key TEXT,                           -- encrypted store key, never exported
  reference_media        TEXT NOT NULL DEFAULT '[]',     -- JSON [{name, key, sha256}] of consented photos (keys only)
  metadata_hash          TEXT,
  ipfs_cid               TEXT,
  arweave_tx             TEXT,
  created_at             INTEGER NOT NULL,
  PRIMARY KEY (form_id, version)
);

CREATE TABLE IF NOT EXISTS morph_sessions (
  id            TEXT PRIMARY KEY,                        -- ms_<uuid>
  owner_wallet  TEXT NOT NULL,
  form_id       TEXT NOT NULL REFERENCES forms(id),
  form_version  INTEGER NOT NULL,
  job_id        TEXT,
  status        TEXT NOT NULL DEFAULT 'live' CHECK (status IN ('live','ended','killed')),
  created_at    INTEGER NOT NULL
);

-- Cum Node miners. Identity = Ed25519 public key; node id = 'cn_' + sha256(pubkey)[0:32].
CREATE TABLE IF NOT EXISTS miner_nodes (
  id                TEXT PRIMARY KEY,
  public_key        TEXT NOT NULL UNIQUE,                -- base64 raw 32-byte Ed25519 key
  label             TEXT,
  capabilities      TEXT NOT NULL DEFAULT '{}',          -- JSON {gpu:{name,vram_gb,compute_capability,cuda}, dev, runners[]}
  queues            TEXT NOT NULL DEFAULT '[]',          -- JSON opted-in queues
  adult_opt_in_at   INTEGER,                             -- operator opt-in to adult.* queues
  adult_terms_version TEXT,
  status            TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended')),
  registered_at     INTEGER NOT NULL,
  last_seen         INTEGER
);

-- Signed work receipts. Recorded UNVERIFIED: payouts must not be computed from these until the
-- coordinator independently verifies the work (see docs/architecture/forge-voice.md#miner).
CREATE TABLE IF NOT EXISTS job_receipts (
  job_id        TEXT PRIMARY KEY REFERENCES jobs(id),
  node_id       TEXT NOT NULL REFERENCES miner_nodes(id),
  result_hash   TEXT NOT NULL,
  receipt       TEXT NOT NULL,                           -- canonical JSON as signed
  signature     TEXT NOT NULL,                           -- base64 Ed25519
  error         TEXT,
  verification  TEXT NOT NULL DEFAULT 'unverified' CHECK (verification IN ('unverified','verified','rejected')),
  created_at    INTEGER NOT NULL
);

-- Separate adult job queues (adult.*). Never shared with the marketplace compute queue.
CREATE TABLE IF NOT EXISTS jobs (
  id             TEXT PRIMARY KEY,                       -- job_<uuid>
  queue          TEXT NOT NULL,
  kind           TEXT NOT NULL,
  gpu            TEXT NOT NULL,                          -- JSON GPU requirements
  consent_ref    TEXT,                                   -- JSON {consentId, kind, token, expiresAt}
  inputs         TEXT NOT NULL,                          -- JSON
  form_id        TEXT,
  consent_ids    TEXT NOT NULL DEFAULT '[]',             -- JSON array, for revocation fan-out
  status         TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','running','submitted','failed','cancelled')),
  cancel_reason  TEXT,
  miner_id       TEXT REFERENCES miner_nodes(id),
  started_at     INTEGER,
  last_heartbeat INTEGER,
  acked_at       INTEGER,                                -- miner confirmed stop
  ack_reason     TEXT,
  wiped          INTEGER,                                -- miner confirmed job-scoped media wiped
  deadline       INTEGER NOT NULL,
  created_at     INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_jobs_queue ON jobs(queue, status);

CREATE TABLE IF NOT EXISTS job_controls (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  job_id     TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  message    TEXT NOT NULL,                              -- JSON control message (e.g. form switch)
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS takedowns (
  id          TEXT PRIMARY KEY,                          -- td_<uuid>
  form_id     TEXT,
  consent_id  TEXT,
  reason      TEXT NOT NULL,
  contact     TEXT,
  action      TEXT NOT NULL,                             -- suspended | revoked | queued_review
  created_at  INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS auth_nonces (
  nonce       TEXT PRIMARY KEY,
  expires_at  INTEGER NOT NULL
);

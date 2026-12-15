'use strict';
/**
 * Prompt Forge data model (JSDoc typedefs — the repo is plain CommonJS, no TS build).
 * Canonical JSON Schemas live in ../schemas/*.schema.json; SQL in ../db/migrations.
 */

/**
 * @typedef {Object} CreatorProfile
 * @property {string} wallet               lowercase 0x address
 * @property {string|null} identityVerificationId  provider reference (no raw ID docs stored)
 * @property {boolean} ageVerified         18+ confirmed by identity provider
 * @property {number|null} ageVerifiedAt   ms epoch
 * @property {number|null} adultOptInAt    explicit opt-in to adult features (ms epoch)
 */

/**
 * Real-person likeness consent. Only the verified uploader may consent, and only for
 * their own face. There is no third-party / celebrity path.
 * @typedef {Object} LikenessConsent
 * @property {string} id                   'lc_<uuid>'
 * @property {'likeness'} kind
 * @property {string} wallet
 * @property {string} identityVerificationId
 * @property {boolean} ageVerified         must be true (18+)
 * @property {'selfie_liveness'} livenessMethod
 * @property {string} livenessCaptureHash  sha256 of the liveness selfie (raw kept in encrypted private store only)
 * @property {string} referenceSetHash     sha256 over sorted sha256s of the verified reference photos
 * @property {string[]} referencePhotoHashes
 * @property {number} matchScore           face-match score selfie vs reference photos
 * @property {string} matchModel           e.g. 'insightface-arcface-r100'
 * @property {string} consentTextVersion   version of the consent language accepted
 * @property {number} consentedAt
 * @property {number|null} revokedAt
 * @property {'active'|'revoked'} status
 */

/**
 * Voice consent. Same rules: own voice only, verified by a spoken liveness phrase.
 * @typedef {Object} VoiceConsent
 * @property {string} id                   'vc_<uuid>'
 * @property {'voice'} kind
 * @property {string} wallet
 * @property {string} identityVerificationId
 * @property {boolean} ageVerified
 * @property {'spoken_phrase'} livenessMethod
 * @property {string} livenessPhrase       server-issued random phrase the speaker read aloud
 * @property {string} livenessCaptureHash
 * @property {string} referenceClipHash    sha256 of the ~6 s enrollment clip
 * @property {number} matchScore           speaker-verification score phrase vs clip
 * @property {string} matchModel           e.g. 'ecapa-tdnn-voxceleb'
 * @property {string} consentTextVersion
 * @property {number} consentedAt
 * @property {number|null} revokedAt
 * @property {'active'|'revoked'} status
 */

/**
 * @typedef {Object} BodyMorph
 * @property {number} [bust]        -1..1 slider
 * @property {number} [hips]        -1..1
 * @property {number} [glutes]      -1..1
 * @property {number} [waist]       -1..1
 * @property {number} [height]      -1..1
 * @property {number} [muscle]      -1..1
 * @property {string} [skinTone]    free-form or palette key
 * @property {string} [skinTexture] e.g. 'scales', 'chrome', 'freckles'
 * @property {'human'|'alien'|'demon'|'elf'|'android'|'custom'} [species]
 * @property {number} [extraLimbs]  0..4 (extra arms) — synthetic only rendering hint
 * @property {string[]} [features]  e.g. ['horns', 'tail', 'wings', 'glowing_eyes']
 */

/**
 * @typedef {Object} ForgeForm
 * @property {string} id                   'ff_<uuid>'
 * @property {string} ownerWallet
 * @property {number} version              monotonically increasing; each save = new version row
 * @property {string} name
 * @property {'synthetic'|'likeness'} kind synthetic = no real person; likeness = the owner's own face
 * @property {'prompt'|'photos'} source
 * @property {string|null} prompt
 * @property {string|null} negativePrompt
 * @property {BodyMorph} morph
 * @property {string|null} likenessConsentId   REQUIRED when kind === 'likeness'
 * @property {string|null} voiceConsentId      set when a cloned voice is attached
 * @property {string|null} voiceProfileId      id in services/voice
 * @property {string|null} referenceSetHash    hash pointer only, never images
 * @property {string|null} identityEmbeddingRef encrypted-store key of the InstantID embedding
 * @property {{workflow: string, instantIdWeight?: number, controlnet?: string[], seed?: number}} pipeline
 * @property {'draft'|'active'|'revoked'} status
 * @property {{ipfsCid: string|null, arweaveTx: string|null, metadataHash: string|null}|null} pinned
 * @property {number} createdAt
 * @property {number} updatedAt
 */

/**
 * Job pulled by Cum Node miners from an adult.* queue. Canonical: ../schemas/miner-job.schema.json
 * @typedef {Object} MinerJob
 * @property {string} jobId
 * @property {string} queue
 * @property {'forge.preview'|'morph.stream'|'voice.stream'|'voice.enroll'} kind
 * @property {{min_vram_gb: number, min_compute_capability: string, cuda: string, est_runtime_s?: number}} gpu
 * @property {{consentId: string, kind: 'likeness'|'voice', token: string, expiresAt: number}|null} consentRef
 * @property {Object} inputs
 * @property {number} deadline
 */

module.exports = {};

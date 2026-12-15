'use strict';
/**
 * Soulbound-style form metadata + pinning.
 *
 * The metadata is wallet-bound (ownerWallet, transferable: false) and holds only hashes
 * and pointers. It NEVER contains raw photos, voice audio, or identity embeddings.
 * Optional on-chain anchor: an ERC-5192 (minimal soulbound) token whose tokenURI is
 * ar://<tx> or ipfs://<cid>. Minting the token is out of scope for this skeleton.
 */

const crypto = require('node:crypto');

const FORBIDDEN_KEYS = ['photos', 'livenessSelfie', 'referenceClip', 'livenessAudio', 'embedding', 'identityEmbeddingRef'];

function buildFormMetadata(form) {
  const meta = {
    schema: 'x3star.forge.form/1',
    formId: form.id,
    version: form.version,
    name: form.name,
    ownerWallet: form.ownerWallet,
    transferable: false,
    kind: form.kind,
    source: form.source,
    // prompt is creator-authored text, safe to publish; the creator can choose to omit it
    prompt: form.prompt || null,
    morph: form.morph || {},
    pipeline: { workflow: form.pipeline && form.pipeline.workflow },
    likeness: form.kind === 'likeness'
      ? { consentId: form.likenessConsentId, referenceSetHash: form.referenceSetHash }
      : null,
    voice: form.voiceConsentId ? { consentId: form.voiceConsentId, voiceProfileId: form.voiceProfileId } : null,
    // Loaders MUST call GET /api/forge/internal/consent/:id/check before using a likeness/voice form.
    revocationCheck: '/api/forge/internal/consent/{consentId}/check',
    createdAt: new Date(form.createdAt).toISOString()
  };
  assertNoBiometrics(meta);
  const metadataHash = crypto.createHash('sha256').update(JSON.stringify(meta)).digest('hex');
  return { meta, metadataHash };
}

function assertNoBiometrics(obj) {
  const walk = (o) => {
    if (!o || typeof o !== 'object') return;
    for (const k of Object.keys(o)) {
      if (FORBIDDEN_KEYS.includes(k)) throw new Error(`metadata must not contain ${k}`);
      walk(o[k]);
    }
  };
  walk(obj);
}

/**
 * @typedef {Object} Pinner
 * @property {(json: object) => Promise<string>} pinIpfs       returns CID
 * @property {(json: object) => Promise<string>} pinArweave    returns tx id
 * TODO: implement with web3.storage / Pinata (IPFS) and arweave-js or Irys (Arweave).
 * Note: Arweave is permanent. Revocation flips status in our index + the consent check
 * endpoint; the pinned record itself cannot be deleted, which is why it holds no biometrics.
 */

module.exports = { buildFormMetadata, assertNoBiometrics };

'use strict';
/**
 * Verification interfaces: identity/age provider, face match, voice match.
 *
 * Production implementations (TODO):
 *  - IdentityProvider: a KYC/age vendor (e.g. Persona, Veriff, Yoti) — we store only their
 *    verification id + 18+ boolean, never the ID document.
 *  - FaceMatcher: InsightFace ArcFace embeddings + passive liveness model; compare liveness
 *    selfie vs each reference photo; all photos must match above threshold.
 *  - VoiceMatcher: ECAPA-TDNN speaker embeddings (SpeechBrain) + ASR check that the
 *    server-issued liveness phrase was actually spoken.
 *
 * Defaults throw HttpError 501 so nothing silently "passes". Dev stubs only with FORGE_DEV_STUBS=1.
 */

const crypto = require('node:crypto');
const cfg = require('../config');
const { notImplemented } = require('../errors');

/**
 * @typedef {Object} IdentityProvider
 * @property {(input: {wallet: string, providerToken: string}) => Promise<{verificationId: string, over18: boolean}>} verify
 */
/**
 * @typedef {Object} FaceMatcher
 * @property {(input: {livenessSelfie: Buffer, photos: Buffer[]}) => Promise<{live: boolean, scores: number[], model: string}>} match
 */
/**
 * @typedef {Object} VoiceMatcher
 * @property {(input: {livenessAudio: Buffer, expectedPhrase: string, referenceClip: Buffer}) => Promise<{live: boolean, phraseMatched: boolean, score: number, model: string}>} match
 */

const unconfigured = {
  identity: { async verify() { throw notImplemented('Identity / age provider'); } },
  face: { async match() { throw notImplemented('Face matcher'); } },
  voice: { async match() { throw notImplemented('Voice matcher'); } }
};

// DEV ONLY. Deterministic fakes so the API can be exercised end to end.
const devStubs = {
  identity: { async verify({ providerToken }) { return { verificationId: `dev_${providerToken}`, over18: providerToken !== 'minor' }; } },
  face: { async match({ photos }) { return { live: true, scores: photos.map(() => 0.93), model: 'dev-stub' }; } },
  voice: { async match() { return { live: true, phraseMatched: true, score: 0.9, model: 'dev-stub' }; } }
};

function defaultVerifiers() {
  return cfg.DEV_STUBS ? devStubs : unconfigured;
}

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const setHash = (hashes) => sha256(Buffer.from(hashes.slice().sort().join(':')));

function newLivenessPhrase() {
  const words = ['amber', 'river', 'neon', 'falcon', 'velvet', 'quartz', 'harbor', 'ember', 'cobalt', 'meadow', 'signal', 'orbit'];
  const pick = () => words[crypto.randomInt(words.length)];
  return `${pick()} ${pick()} ${crypto.randomInt(10, 99)} ${pick()} ${pick()}`;
}

module.exports = { defaultVerifiers, devStubs, sha256, setHash, newLivenessPhrase };

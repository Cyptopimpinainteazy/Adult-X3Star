'use strict';
/* Biometric uploads (face photos, liveness selfie, voice clips). Memory storage only:
   bytes are hashed, verified, then handed to the encrypted private store. They are never
   written to the public uploads dir, never put in metadata, never sent to IPFS/Arweave. */
const crypto = require('node:crypto');
const multer = require('multer');
const cfg = require('./config');
const { HttpError, notImplemented } = require('./errors');

const IMAGE = ['image/jpeg', 'image/png', 'image/webp'];
const AUDIO = ['audio/wav', 'audio/x-wav', 'audio/wave', 'audio/webm', 'audio/ogg', 'audio/mpeg', 'audio/mp4'];

const photoUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: cfg.PHOTOS.MAX_MB * 1024 * 1024, files: cfg.PHOTOS.MAX + 1 },
  fileFilter: (_req, file, cb) => (IMAGE.includes(file.mimetype) ? cb(null, true) : cb(new HttpError(415, 'unsupported_type', 'Use JPG, PNG or WEBP')))
}).fields([{ name: 'photos', maxCount: cfg.PHOTOS.MAX }, { name: 'livenessSelfie', maxCount: 1 }]);

const audioUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: cfg.AUDIO.MAX_MB * 1024 * 1024, files: 2 },
  fileFilter: (_req, file, cb) => (AUDIO.includes(file.mimetype) ? cb(null, true) : cb(new HttpError(415, 'unsupported_type', 'Use WAV, WEBM, OGG, MP3 or M4A')))
}).fields([{ name: 'livenessAudio', maxCount: 1 }, { name: 'referenceClip', maxCount: 1 }]);

/** Confirm bytes match the declared image type. */
function sniffImage(buf, mime) {
  const hex = buf.subarray(0, 12).toString('hex');
  if (mime === 'image/jpeg') return hex.startsWith('ffd8ff');
  if (mime === 'image/png') return hex.startsWith('89504e470d0a1a0a');
  if (mime === 'image/webp') return buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP';
  return false;
}

const files = (req, field) => (req.files && req.files[field]) || [];
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

function requirePhotos(req, { min = cfg.PHOTOS.MIN, max = cfg.PHOTOS.MAX } = {}) {
  const photos = files(req, 'photos');
  if (photos.length < min || photos.length > max) throw new HttpError(400, 'photo_count', `Upload between ${min} and ${max} photos`);
  for (const p of photos) if (!sniffImage(p.buffer, p.mimetype)) throw new HttpError(415, 'bad_file', 'A photo does not match its file type');
  return photos;
}

/**
 * Encrypted private object store for raw biometrics (per-wallet key, envelope encryption, KMS).
 * @typedef {{ put: (wallet: string, kind: string, buf: Buffer) => Promise<string>, get: (key: string) => Promise<Buffer>, purge: (wallet: string, consentId: string) => Promise<void> }} PrivateStore
 * TODO(prod): S3/R2 with SSE-KMS per-wallet data keys; purge on revocation; short-lived presigned GETs for miners.
 */
const unconfiguredStore = { async put() { throw notImplemented('Encrypted biometric store'); }, async get() { throw notImplemented('Encrypted biometric store'); }, async purge() {} };

/* DEV ONLY (FORGE_DEV_STUBS=1): process memory, lost on restart, purge drops a wallet's blobs. */
function createDevMemoryStore() {
  const blobs = new Map(); // key -> { wallet, buf }
  return {
    async put(wallet, kind, buf) { const key = `devmem://${wallet}/${kind}/${sha256(buf)}`; blobs.set(key, { wallet, buf: Buffer.from(buf) }); return key; },
    async get(key) { const b = blobs.get(key); if (!b) throw new HttpError(404, 'media_gone', 'Media not found (purged?)'); return b.buf; },
    async purge(wallet) { for (const [k, v] of blobs) if (v.wallet === wallet) blobs.delete(k); }
  };
}

module.exports = { photoUpload, audioUpload, sniffImage, files, sha256, requirePhotos, unconfiguredStore, createDevMemoryStore };

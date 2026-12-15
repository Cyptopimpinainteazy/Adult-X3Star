'use strict';
/* Prompt Forge config. Everything adult sits behind FORGE_ADULT_ENABLED (off by default). */
const path = require('node:path');

const bool = (v, d) => (v === undefined || v === '' ? d : /^(1|true|yes|on)$/i.test(v));
const num = (v, d) => (v === undefined || v === '' || Number.isNaN(Number(v)) ? d : Number(v));
const DATA_DIR = path.resolve(__dirname, '..', process.env.DATA_DIR || 'data');

module.exports = {
  ENABLED: bool(process.env.FORGE_ADULT_ENABLED, false),
  PORT: num(process.env.FORGE_PORT, 3010),
  HOST: process.env.FORGE_HOST || '127.0.0.1',
  DB_FILE: process.env.FORGE_DB_FILE || path.join(DATA_DIR, 'forge.db'), // separate from marketplace x3star.db
  DEV_STUBS: bool(process.env.FORGE_DEV_STUBS, false),                 // fake verifiers; never in production
  VOICE_SERVICE_URL: process.env.VOICE_SERVICE_URL || 'http://127.0.0.1:8090',
  INTERNAL_TOKEN: process.env.FORGE_INTERNAL_TOKEN || '',
  FACE_MATCH_THRESHOLD: num(process.env.FORGE_FACE_MATCH_THRESHOLD, 0.8),
  VOICE_MATCH_THRESHOLD: num(process.env.FORGE_VOICE_MATCH_THRESHOLD, 0.75),
  CONSENT_TEXT_VERSION: process.env.FORGE_CONSENT_TEXT_VERSION || 'likeness-voice-consent/2026-11',
  OPT_IN_TERMS_VERSION: process.env.FORGE_OPT_IN_TERMS_VERSION || 'adult-features/2026-11',
  AUTH_MAX_AGE_MS: 5 * 60 * 1000,
  /* Cum Node miners */
  MINER_ENROLL_TOKEN: process.env.FORGE_MINER_ENROLL_TOKEN || '',      // operator enrollment secret for /miner/nodes/register
  ADULT_NODE_TERMS_VERSION: process.env.FORGE_ADULT_NODE_TERMS_VERSION || 'adult-node-operator/2026-11',
  NODE_SIG_MAX_AGE_MS: 60 * 1000,
  HEARTBEAT_INTERVAL_MS: 2000,                                         // miners must heartbeat at least this often
  PHOTOS: { MIN: 5, MAX: 20, MAX_MB: 8 },
  AUDIO: { MAX_MB: 10 },
  /* Separate miner queues: never the marketplace compute queue. */
  QUEUES: { MORPH: 'adult.morph.v1', VOICE: 'adult.voice.v1', PREVIEW: 'adult.forge-preview.v1' }
};

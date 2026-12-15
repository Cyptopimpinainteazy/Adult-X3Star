'use strict';
/* Prompt Forge Express app. Everything is injectable so tests run with :memory: + fakes.
   Mount points (all under /api/forge, never under the marketplace /api):
     POST /api/forge/takedown          public
     /api/forge/internal/*             X-Forge-Internal-Token (voice service, moderation)
     /api/forge/miner/*                Ed25519-signed Cum Node requests (register uses enrollment token)
     everything else                   wallet signature + 18+ + adult opt-in */
const express = require('express');
const cfg = require('./config');
const { openDb } = require('./db');
const { createRepo } = require('./repo');
const { createQueue } = require('./jobs/queue');
const { createWalletAuth, internalAuth } = require('./middleware/walletAuth');
const { createAdultGate } = require('./middleware/adultGate');
const { defaultVerifiers } = require('./consent/verification');
const { createVoiceClient } = require('./clients/voiceClient');
const { unconfiguredStore, createDevMemoryStore } = require('./uploads');
const { createNodeAuth } = require('./middleware/nodeAuth');
const { HttpError, errorHandler } = require('./errors');

function createApp(opts = {}) {
  const h = opts.dbHandle || openDb(opts.dbFile || cfg.DB_FILE);
  const repo = createRepo(h);
  const queue = createQueue(h);
  const deps = {
    h, repo, queue,
    verifiers: opts.verifiers || defaultVerifiers(),
    pinner: opts.pinner || null, // TODO: IPFS (web3.storage/Pinata) + Arweave (Irys) pinner
    privateStore: opts.privateStore || (cfg.DEV_STUBS ? createDevMemoryStore() : unconfiguredStore),
    voiceClient: opts.voiceClient === undefined ? createVoiceClient({ baseUrl: cfg.VOICE_SERVICE_URL, internalToken: cfg.INTERNAL_TOKEN }) : opts.voiceClient
  };
  deps.gate = createAdultGate(repo);

  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => { res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Cache-Control', 'no-store'); next(); });
  app.use(express.json({ limit: '256kb', verify: (req, _res, buf) => { req.rawBody = buf; } })); // raw body for node signatures

  const api = express.Router();
  api.get('/health', (_req, res) => res.json({ ok: true, service: 'forge', adult: cfg.ENABLED }));
  api.use(require('./routes/takedown')(deps));
  api.use('/internal', internalAuth, require('./routes/internal')(deps));
  api.use('/miner', require('./routes/miner')(deps, createNodeAuth(repo)));   // Cum Node miners (Ed25519-signed)
  api.use(createWalletAuth(repo, { verifySignature: opts.verifySignature }));
  api.use(require('./routes/identity')(deps));
  api.use(require('./routes/consent')(deps));
  api.use(require('./routes/forms')(deps));
  api.use(require('./routes/sessions')(deps));
  app.use('/api/forge', api);

  app.use((req, _res, next) => next(new HttpError(404, 'not_found', 'Not found')));
  app.use(errorHandler);
  app.locals.deps = deps;
  return app;
}

module.exports = { createApp };

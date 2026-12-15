'use strict';
/* Service-to-service routes (X-Forge-Internal-Token): consent checks for the voice service
   and moderation actions. Miners use routes/miner.js. */
const express = require('express');
const { HttpError } = require('../errors');
const { checkConsent } = require('../consent/consentCheck');
const { revokeConsentCascade, suspendForm } = require('../consent/revoke');

module.exports = function internalRoutes(deps) {
  const { repo, queue } = deps;
  const r = express.Router();

  /* GET /internal/consent/:id/check?wallet=0x..&kind=voice -> { valid, code?, consent? } */
  r.get('/consent/:id/check', (req, res) => {
    const c = repo.getConsent(req.params.id);
    const kind = req.query.kind || (c && c.kind);
    const out = checkConsent(repo, req.params.id, { kind, wallet: req.query.wallet ? String(req.query.wallet).toLowerCase() : undefined });
    if (!out.ok) return res.json({ valid: false, code: out.code });
    const c2 = out.consent;
    /* hashes only, so the voice service / miners can confirm the exact clip/photos that were verified */
    res.json({ valid: true, consent: { id: c2.id, kind: c2.kind, wallet: c2.wallet, status: c2.status, referenceClipHash: c2.referenceClipHash || null, referenceSetHash: c2.referenceSetHash || null } });
  });

  /* Miner pull/heartbeat/result moved to routes/miner.js (Ed25519-signed per node). */

  /* Moderation: confirm a takedown. */
  r.post('/moderation/forms/:id/revoke', async (req, res) => res.json(await suspendForm(deps, req.params.id, 'revoked')));
  r.post('/moderation/consent/:id/revoke', async (req, res) => {
    if (!repo.getConsent(req.params.id)) throw new HttpError(404, 'not_found', 'Consent not found');
    res.json(await revokeConsentCascade(deps, req.params.id, String((req.body && req.body.reason) || 'moderation')));
  });

  return r;
};

'use strict';
/* 18+ identity verification and the explicit adult-features opt-in. */
const express = require('express');
const cfg = require('../config');
const { HttpError, bad } = require('../errors');

module.exports = function identityRoutes({ repo, verifiers, gate }) {
  const r = express.Router();

  r.get('/me', (req, res) => res.json({ profile: repo.ensureProfile(req.wallet) }));

  /* POST /identity/verify { providerToken } — token from the KYC/age vendor's client SDK. */
  r.post('/identity/verify', async (req, res) => {
    const providerToken = String((req.body && req.body.providerToken) || '');
    if (!providerToken) throw bad('providerToken is required');
    const v = await verifiers.identity.verify({ wallet: req.wallet, providerToken });
    const profile = repo.setAgeVerified(req.wallet, v.verificationId, v.over18);
    if (!v.over18) throw new HttpError(403, 'under_18', 'You must be 18 or older');
    res.json({ profile });
  });

  /* POST /opt-in { accept: true, termsVersion } — explicit adult opt-in, 18+ required. */
  r.post('/opt-in', gate.requireAgeVerified, (req, res) => {
    const { accept, termsVersion } = req.body || {};
    if (accept !== true) throw bad('accept must be true', 'opt_in_not_accepted');
    if (termsVersion !== cfg.OPT_IN_TERMS_VERSION) throw bad(`termsVersion must be ${cfg.OPT_IN_TERMS_VERSION}`, 'terms_version');
    res.json({ profile: repo.setOptIn(req.wallet, termsVersion, true) });
  });

  r.delete('/opt-in', gate.requireAgeVerified, (req, res) => res.json({ profile: repo.setOptIn(req.wallet, null, false) }));

  return r;
};

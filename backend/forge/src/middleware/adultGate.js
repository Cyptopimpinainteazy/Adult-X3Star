'use strict';
/* Adult feature gate, on every Forge route except identity verification + opt-in:
   1. FORGE_ADULT_ENABLED on (the server won't boot otherwise; re-checked here)
   2. creator is 18+ verified by the identity provider
   3. creator explicitly opted in to adult features */
const cfg = require('../config');
const { HttpError } = require('../errors');

function createAdultGate(repo) {
  function requireAgeVerified(req, _res, next) {
    if (!cfg.ENABLED) return next(new HttpError(404, 'not_found', 'Not found'));
    const p = repo.getProfile(req.wallet);
    if (!p || !p.ageVerified) return next(new HttpError(403, 'age_unverified', 'Verify you are 18+ first'));
    req.profile = p; next();
  }
  function requireAdultOptIn(req, res, next) {
    requireAgeVerified(req, res, (err) => {
      if (err) return next(err);
      if (!req.profile.adultOptInAt) return next(new HttpError(403, 'opt_in_required', 'Opt in to adult features first'));
      next();
    });
  }
  return { requireAgeVerified, requireAdultOptIn };
}

module.exports = { createAdultGate };

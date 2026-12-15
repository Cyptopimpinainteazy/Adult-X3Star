'use strict';
/* The ONE consent check. Used by every route that ingests face photos or voice clips, every
   load/session of a likeness or voice form, and every miner job (via /internal/consent/:id/check).
   Valid = exists, right kind, owned by the calling wallet, active (not revoked), subject 18+. */
const { HttpError } = require('../errors');

function checkConsent(repo, consentId, { kind, wallet }) {
  if (!consentId) return { ok: false, status: 403, code: 'consent_required', message: `A ${kind} consent is required` };
  const c = repo.getConsent(consentId);
  if (!c || c.kind !== kind) return { ok: false, status: 403, code: 'consent_invalid', message: `Invalid ${kind} consent` };
  if (wallet && c.wallet !== wallet) return { ok: false, status: 403, code: 'consent_not_owner', message: 'Consent belongs to another wallet' };
  if (c.status !== 'active' || c.revokedAt) return { ok: false, status: 410, code: 'consent_revoked', message: `${kind} consent was revoked` };
  if (!c.ageVerified) return { ok: false, status: 403, code: 'age_unverified', message: 'Consent subject is not age verified' };
  return { ok: true, consent: c };
}

function assertConsent(repo, consentId, opts) {
  const r = checkConsent(repo, consentId, opts);
  if (!r.ok) throw new HttpError(r.status, r.code, r.message);
  return r.consent;
}

module.exports = { checkConsent, assertConsent };

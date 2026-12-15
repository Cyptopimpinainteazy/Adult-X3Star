'use strict';
/* Public takedown intake (no wallet needed: the person depicted may not have one).
   Fail-safe: a report against a likeness form or a consent suspends it IMMEDIATELY pending review;
   a report against a synthetic form is queued for review. Moderators confirm via /internal/moderation.
   TODO(prod): rate limit per IP, captcha, notify the trust & safety queue. */
const express = require('express');
const { bad } = require('../errors');
const { suspendForm } = require('../consent/revoke');

const REASONS = ['my_likeness_without_consent', 'my_voice_without_consent', 'minor_depicted', 'other'];

module.exports = function takedownRoutes(deps) {
  const { repo } = deps;
  const r = express.Router();

  r.post('/takedown', async (req, res) => {
    const b = req.body || {};
    if (!REASONS.includes(b.reason)) throw bad(`reason must be one of: ${REASONS.join(', ')}`);
    const formId = b.formId ? String(b.formId) : null;
    const consentId = b.consentId ? String(b.consentId) : null;
    if (!formId && !consentId) throw bad('formId or consentId is required');
    const affected = [];
    if (formId) {
      const f = repo.getForm(formId);
      if (f && (f.kind === 'likeness' || f.voiceConsentId || b.reason === 'minor_depicted')) affected.push(await suspendForm(deps, f.id));
    }
    if (consentId && repo.getConsent(consentId)) {
      for (const fid of repo.formIdsByConsent(consentId)) affected.push(await suspendForm(deps, fid));
    }
    const action = affected.length ? 'suspended' : 'queued_review';
    const td = repo.addTakedown({ formId, consentId, reason: b.reason, contact: b.contact ? String(b.contact).slice(0, 200) : null, action });
    res.status(202).json({ takedownId: td.id, action, affected });
  });

  return r;
};

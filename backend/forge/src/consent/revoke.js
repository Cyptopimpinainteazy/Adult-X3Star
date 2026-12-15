'use strict';
/* Revocation / takedown cascade. One call does all of it, synchronously where we own the state:
   consent -> revoked; every form using it -> revoked; queued/running miner jobs -> cancelled;
   live morph sessions -> killed; voice service told to purge embeddings + close streams;
   encrypted biometric store purged. Miners also re-check consent on every heartbeat. */

async function revokeConsentCascade({ repo, queue, voiceClient, privateStore }, consentId, reason) {
  const consent = repo.revokeConsent(consentId, reason);
  const formIds = repo.formIdsByConsent(consentId);
  for (const fid of formIds) repo.setFormStatus(fid, 'revoked');
  const cancelledJobs = [...queue.cancelByConsent(consentId, 'consent_revoked'), ...formIds.flatMap(fid => queue.cancelByForm(fid, 'consent_revoked'))];
  const killedSessions = repo.killSessionsForForms(formIds);
  const notes = [];
  if (consent && consent.kind === 'voice' && voiceClient) {
    try { await voiceClient.revokeConsent(consentId); } catch (e) { notes.push(`voice service purge pending: ${e.message}`); /* TODO: outbox + retry */ }
  }
  try { await privateStore.purge(consent && consent.wallet, consentId); } catch (e) { notes.push(`biometric purge pending: ${e.message}`); }
  return { consent, revokedForms: formIds, cancelledJobs: [...new Set(cancelledJobs)], killedSessions, notes };
}

async function suspendForm({ repo, queue }, formId, status = 'suspended') {
  repo.setFormStatus(formId, status);
  const cancelledJobs = queue.cancelByForm(formId, `form_${status}`);
  const killedSessions = repo.killSessionsForForms([formId]);
  return { formId, status, cancelledJobs, killedSessions };
}

module.exports = { revokeConsentCascade, suspendForm };

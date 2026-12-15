'use strict';
/* Live morph sessions and mid-stream form switching. A session = one morph.stream job on the
   adult.morph queue (+ an optional voice.stream job on adult.voice), driven by control messages. */
const express = require('express');
const cfg = require('../config');
const { HttpError, bad } = require('../errors');
const { assertConsent } = require('../consent/consentCheck');

module.exports = function sessionRoutes({ repo, gate, queue }) {
  const r = express.Router();
  r.use('/sessions', gate.requireAdultOptIn);

  function usableForm(formId, version, wallet) {
    const f = repo.getForm(String(formId || ''), version);
    if (!f || f.ownerWallet !== wallet) throw new HttpError(404, 'not_found', 'Form not found');
    if (f.status === 'revoked' || f.status === 'suspended') throw new HttpError(410, `form_${f.status}`, `This form was ${f.status}`);
    const refs = [];
    if (f.kind === 'likeness') refs.push({ consentId: assertConsent(repo, f.likenessConsentId, { kind: 'likeness', wallet }).id, kind: 'likeness' });
    if (f.voiceConsentId) refs.push({ consentId: assertConsent(repo, f.voiceConsentId, { kind: 'voice', wallet }).id, kind: 'voice' });
    return { f, refs };
  }
  function ownSession(req) {
    const s = repo.getSession(req.params.id);
    if (!s || s.ownerWallet !== req.wallet) throw new HttpError(404, 'not_found', 'Session not found');
    if (s.status !== 'live') throw new HttpError(409, 'session_not_live', `Session is ${s.status}`);
    return s;
  }

  /* POST /sessions { formId, version? } -> { session, morphJob, voiceJob? } */
  r.post('/sessions', (req, res) => {
    const b = req.body || {};
    const { f, refs } = usableForm(b.formId, b.version ? Number(b.version) : undefined, req.wallet);
    const session = repo.createSession({ ownerWallet: req.wallet, formId: f.id, formVersion: f.version });
    const morphJob = queue.enqueue(cfg.QUEUES.MORPH, 'morph.stream', {
      formId: f.id, consentRefs: refs.filter(x => x.kind === 'likeness'),
      inputs: { sessionId: session.id, formId: f.id, version: f.version, kind: f.kind, workflow: f.pipeline.workflow || 'x3star-realtime-morph@1', prompt: f.prompt, negativePrompt: f.negativePrompt, morph: f.morph, pipeline: f.pipeline,
        likenessConsentId: f.likenessConsentId, identityRef: f.referenceSetHash, media: f.kind === 'likeness' ? repo.formMedia(f.id, f.version) : [] }
    });
    let voiceJob = null;
    if (f.voiceConsentId) {
      voiceJob = queue.enqueue(cfg.QUEUES.VOICE, 'voice.stream', {
        formId: f.id, consentRefs: refs.filter(x => x.kind === 'voice'),
        inputs: { sessionId: session.id, formId: f.id, voiceProfileId: f.voiceProfileId, voiceConsentId: f.voiceConsentId, wallet: f.ownerWallet, avSync: { clock: 'session_pts_ms', videoJobId: morphJob.jobId }, media: repo.voiceClipMedia(f.voiceConsentId) }
      });
    }
    repo.setSessionJob(session.id, morphJob.jobId);
    res.status(201).json({ session: repo.getSession(session.id), morphJob, voiceJob });
  });

  /* POST /sessions/:id/switch { formId, version?, transitionMs? } — mid-stream form switch.
     Target form gets the full consent check; the job is bound to any new consent so revocation stops it. */
  r.post('/sessions/:id/switch', (req, res) => {
    const s = ownSession(req); const b = req.body || {};
    const transitionMs = b.transitionMs === undefined ? 400 : Number(b.transitionMs);
    if (!Number.isInteger(transitionMs) || transitionMs < 0 || transitionMs > 5000) throw bad('transitionMs must be 0-5000');
    const { f, refs } = usableForm(b.formId, b.version ? Number(b.version) : undefined, req.wallet);
    for (const ref of refs) queue.addConsent(s.jobId, ref.consentId);
    queue.control(s.jobId, { type: 'switch_form', formId: f.id, version: f.version, kind: f.kind, prompt: f.prompt, negativePrompt: f.negativePrompt, morph: f.morph, pipeline: f.pipeline, likenessConsentId: f.likenessConsentId, identityRef: f.referenceSetHash, transitionMs });
    /* Media for the new form is fetched by the miner through the signed media route of the same job. */
    if (f.kind === 'likeness') queue.addMedia(s.jobId, repo.formMedia(f.id, f.version));
    repo.switchSessionForm(s.id, f.id, f.version);
    res.json({ session: repo.getSession(s.id), switched: { formId: f.id, version: f.version, transitionMs } });
  });

  r.post('/sessions/:id/end', (req, res) => {
    const s = ownSession(req);
    queue.control(s.jobId, { type: 'end' });
    repo.killSessionsForForms([s.formId]);
    res.json({ ended: s.id });
  });

  return r;
};

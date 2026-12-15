'use strict';
/* Prompt Forge forms: create (prompt or 5-20 own photos), save (new version), load, list,
   versions, attach own voice, mint/pin soulbound-style metadata. All behind the adult gate. */
const express = require('express');
const cfg = require('../config');
const { HttpError } = require('../errors');
const V = require('../forms/validate');
const { photoUpload, files, sha256, requirePhotos } = require('../uploads');
const { setHash } = require('../consent/verification');
const { assertConsent } = require('../consent/consentCheck');
const { buildFormMetadata } = require('../pinning/metadata');

module.exports = function formRoutes({ repo, verifiers, gate, queue, pinner, privateStore }) {
  const r = express.Router();
  r.use('/forms', gate.requireAdultOptIn);

  function ownForm(req, version) {
    const f = repo.getForm(req.params.id, version);
    if (!f || f.ownerWallet !== req.wallet) throw new HttpError(404, 'not_found', 'Form not found');
    return f;
  }
  /* Loading or using a likeness/voice form re-checks its consents every time. */
  function assertUsable(f, wallet) {
    if (f.status === 'revoked' || f.status === 'suspended') throw new HttpError(410, `form_${f.status}`, `This form was ${f.status}`);
    if (f.kind === 'likeness') assertConsent(repo, f.likenessConsentId, { kind: 'likeness', wallet });
    if (f.voiceConsentId) assertConsent(repo, f.voiceConsentId, { kind: 'voice', wallet });
  }
  function enqueuePreview(f) {
    const consentRefs = f.kind === 'likeness' ? [{ consentId: f.likenessConsentId, kind: 'likeness' }] : [];
    return queue.enqueue(cfg.QUEUES.PREVIEW, 'forge.preview', { formId: f.id, consentRefs, inputs: {
      formId: f.id, version: f.version, workflow: 'x3star-forge-preview@1', kind: f.kind, prompt: f.prompt, negativePrompt: f.negativePrompt, morph: f.morph, pipeline: f.pipeline,
      likenessConsentId: f.likenessConsentId || null, media: f.kind === 'likeness' ? repo.formMedia(f.id, f.version) : []
    } });
  }

  /* POST /forms  JSON { name, prompt, negativePrompt?, morph?, pipeline? }  — fully synthetic form */
  r.post('/forms', (req, res) => {
    const b = req.body || {};
    if (b.kind && b.kind !== 'synthetic') throw new HttpError(400, 'use_photo_route', 'Likeness forms are created via POST /forms/from-photos with your own likeness consent');
    const form = repo.createForm({ ownerWallet: req.wallet, kind: 'synthetic' }, {
      name: V.str(b.name, 'name', 1, 80), source: 'prompt', prompt: V.prompt(b.prompt, 'prompt', true), negativePrompt: V.prompt(b.negativePrompt, 'negativePrompt', false),
      morph: V.morph(b.morph), pipeline: V.pipeline(b.pipeline)
    });
    const job = enqueuePreview(form);
    res.status(201).json({ form, previewJobId: job.jobId });
  });

  /* POST /forms/from-photos  multipart: likenessConsentId, photos (5-20), livenessSelfie? , name, prompt?, morph?, pipeline?
     Photos must be the consent's verified set, or come with a fresh liveness selfie that matches them. */
  r.post('/forms/from-photos', photoUpload, async (req, res) => {
    const b = req.body || {};
    const consent = assertConsent(repo, b.likenessConsentId, { kind: 'likeness', wallet: req.wallet });
    const photos = requirePhotos(req);
    const hashes = photos.map(p => sha256(p.buffer));
    const known = new Set(consent.referencePhotoHashes);
    if (!hashes.every(h => known.has(h))) {
      const selfie = files(req, 'livenessSelfie')[0];
      if (!selfie) throw new HttpError(422, 'liveness_required', 'New photos need a fresh liveness selfie');
      const m = await verifiers.face.match({ livenessSelfie: selfie.buffer, photos: photos.map(p => p.buffer) });
      if (!m.live || Math.min(...m.scores) < cfg.FACE_MATCH_THRESHOLD) throw new HttpError(422, 'face_mismatch', 'Every photo must be of you (the verified uploader)');
    }
    const referenceMedia = [];
    for (let i = 0; i < photos.length; i++) referenceMedia.push({ name: `ref_${i}`, key: await privateStore.put(req.wallet, 'reference_photo', photos[i].buffer), sha256: hashes[i] });
    const form = repo.createForm({ ownerWallet: req.wallet, kind: 'likeness', likenessConsentId: consent.id }, {
      name: V.str(b.name, 'name', 1, 80), source: 'photos', prompt: V.prompt(b.prompt, 'prompt', false), negativePrompt: V.prompt(b.negativePrompt, 'negativePrompt', false),
      morph: V.morph(b.morph), pipeline: V.pipeline(b.pipeline), referenceSetHash: setHash(hashes), referenceMedia
    });
    const job = enqueuePreview(form);
    res.status(201).json({ form, previewJobId: job.jobId });
  });

  r.get('/forms', (req, res) => res.json({ forms: repo.listForms(req.wallet) }));

  /* GET /forms/:id?version=N — wallet-gated load; likeness/voice consent re-checked. */
  r.get('/forms/:id', (req, res) => {
    const version = req.query.version ? Number(req.query.version) : undefined;
    const f = ownForm(req, version);
    assertUsable(f, req.wallet);
    res.json({ form: f });
  });

  /* PUT /forms/:id { name?, prompt?, negativePrompt?, morph?, pipeline? } — saves a new immutable version. */
  r.put('/forms/:id', (req, res) => {
    const f = ownForm(req); assertUsable(f, req.wallet);
    const b = req.body || {}; const patch = {};
    if (b.name !== undefined) patch.name = V.str(b.name, 'name', 1, 80);
    if (b.prompt !== undefined) patch.prompt = V.prompt(b.prompt, 'prompt', f.source === 'prompt');
    if (b.negativePrompt !== undefined) patch.negativePrompt = V.prompt(b.negativePrompt, 'negativePrompt', false);
    if (b.morph !== undefined) patch.morph = V.morph(b.morph);
    if (b.pipeline !== undefined) patch.pipeline = V.pipeline(b.pipeline);
    const form = repo.addVersion(f.id, patch);
    res.json({ form });
  });

  r.get('/forms/:id/versions', (req, res) => { const f = ownForm(req); res.json({ formId: f.id, versions: repo.listVersions(f.id) }); });

  /* POST /forms/:id/voice { voiceConsentId, voiceProfileId } — attach the owner's own enrolled voice. */
  r.post('/forms/:id/voice', (req, res) => {
    const f = ownForm(req); assertUsable(f, req.wallet);
    const b = req.body || {};
    const vc = assertConsent(repo, b.voiceConsentId, { kind: 'voice', wallet: req.wallet });
    const form = repo.addVersion(f.id, { voiceConsentId: vc.id, voiceProfileId: V.str(b.voiceProfileId, 'voiceProfileId', 3, 80) });
    res.json({ form });
  });

  /* POST /forms/:id/mint { version? } — build soulbound-style metadata (hashes + pointers only) and pin. */
  r.post('/forms/:id/mint', async (req, res) => {
    const version = req.body && req.body.version ? Number(req.body.version) : undefined;
    const f = ownForm(req, version); assertUsable(f, req.wallet);
    const { meta, metadataHash } = buildFormMetadata(f);
    if (!pinner) throw new HttpError(501, 'not_implemented', `Pinning is not configured yet (metadataHash ${metadataHash})`);
    const [ipfsCid, arweaveTx] = await Promise.all([pinner.pinIpfs(meta), pinner.pinArweave(meta)]);
    repo.setPinned(f.id, f.version, { metadataHash, ipfsCid, arweaveTx });
    if (f.status === 'draft') repo.setFormStatus(f.id, 'active');
    res.json({ formId: f.id, version: f.version, metadata: meta, metadataHash, ipfsCid, arweaveTx, tokenURI: arweaveTx ? `ar://${arweaveTx}` : `ipfs://${ipfsCid}` });
  });

  /* GET /forms/:id/metadata — preview exactly what would be pinned. */
  r.get('/forms/:id/metadata', (req, res) => { const f = ownForm(req); res.json(buildFormMetadata(f)); });

  return r;
};

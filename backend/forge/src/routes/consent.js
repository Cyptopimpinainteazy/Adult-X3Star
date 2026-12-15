'use strict';
/* Likeness + voice consent. Own face / own voice ONLY: the liveness capture (selfie or spoken
   phrase) must match the uploaded photos / clip, and the wallet must be 18+ verified.
   There is deliberately no endpoint for anyone else's likeness or voice. */
const express = require('express');
const cfg = require('../config');
const { HttpError, bad } = require('../errors');
const { photoUpload, audioUpload, files, sha256, requirePhotos } = require('../uploads');
const { setHash, newLivenessPhrase } = require('../consent/verification');
const { revokeConsentCascade } = require('../consent/revoke');

function requireConsentAccepted(body) {
  if (String(body.accept) !== 'true') throw bad('You must accept the consent text', 'consent_not_accepted');
  if (body.consentTextVersion !== cfg.CONSENT_TEXT_VERSION) throw bad(`consentTextVersion must be ${cfg.CONSENT_TEXT_VERSION}`, 'consent_text_version');
}

module.exports = function consentRoutes(deps) {
  const { repo, verifiers, gate, privateStore } = deps;
  const r = express.Router();

  /* POST /consent/likeness  multipart: livenessSelfie (1), photos (5-20), accept, consentTextVersion */
  r.post('/consent/likeness', gate.requireAdultOptIn, photoUpload, async (req, res) => {
    requireConsentAccepted(req.body || {});
    const selfie = files(req, 'livenessSelfie')[0];
    if (!selfie) throw bad('livenessSelfie is required', 'liveness_required');
    const photos = requirePhotos(req);
    const m = await verifiers.face.match({ livenessSelfie: selfie.buffer, photos: photos.map(p => p.buffer) });
    if (!m.live) throw new HttpError(422, 'liveness_failed', 'Liveness check failed');
    const minScore = Math.min(...m.scores);
    if (m.scores.length !== photos.length || minScore < cfg.FACE_MATCH_THRESHOLD) throw new HttpError(422, 'face_mismatch', 'Every photo must be of you (the verified uploader)');
    const photoHashes = photos.map(p => sha256(p.buffer));
    await privateStore.put(req.wallet, 'liveness_selfie', selfie.buffer);
    for (const p of photos) await privateStore.put(req.wallet, 'reference_photo', p.buffer);
    const consent = repo.insertLikenessConsent({
      wallet: req.wallet, identityVerificationId: req.profile.identityVerificationId, livenessCaptureHash: sha256(selfie.buffer),
      referenceSetHash: setHash(photoHashes), referencePhotoHashes: photoHashes, matchScore: minScore, matchModel: m.model, consentTextVersion: cfg.CONSENT_TEXT_VERSION
    });
    res.status(201).json({ consent });
  });

  /* POST /consent/voice/challenge -> { phrase } to read aloud within 5 minutes */
  r.post('/consent/voice/challenge', gate.requireAdultOptIn, (req, res) => {
    const phrase = newLivenessPhrase();
    repo.putChallenge(req.wallet, phrase, 5 * 60 * 1000);
    res.json({ phrase, expiresInMs: 5 * 60 * 1000 });
  });

  /* POST /consent/voice  multipart: livenessAudio (the phrase), referenceClip (~6 s), accept, consentTextVersion */
  r.post('/consent/voice', gate.requireAdultOptIn, audioUpload, async (req, res) => {
    requireConsentAccepted(req.body || {});
    const live = files(req, 'livenessAudio')[0]; const clip = files(req, 'referenceClip')[0];
    if (!live || !clip) throw bad('livenessAudio and referenceClip are required', 'audio_required');
    const phrase = repo.takeChallenge(req.wallet);
    if (!phrase) throw new HttpError(409, 'challenge_expired', 'Request a new liveness phrase');
    const m = await verifiers.voice.match({ livenessAudio: live.buffer, expectedPhrase: phrase, referenceClip: clip.buffer });
    if (!m.live || !m.phraseMatched) throw new HttpError(422, 'liveness_failed', 'Spoken liveness phrase not verified');
    if (m.score < cfg.VOICE_MATCH_THRESHOLD) throw new HttpError(422, 'voice_mismatch', 'The clip must be your own voice');
    const clipKey = await privateStore.put(req.wallet, 'voice_reference', clip.buffer);
    const consent = repo.insertVoiceConsent({
      wallet: req.wallet, identityVerificationId: req.profile.identityVerificationId, livenessPhrase: phrase, livenessCaptureHash: sha256(live.buffer),
      referenceClipHash: sha256(clip.buffer), referenceClipKey: clipKey, matchScore: m.score, matchModel: m.model, consentTextVersion: cfg.CONSENT_TEXT_VERSION
    });
    res.status(201).json({ consent });
  });

  r.get('/consent/:id', gate.requireAgeVerified, (req, res) => {
    const c = repo.getConsent(req.params.id);
    if (!c || c.wallet !== req.wallet) throw new HttpError(404, 'not_found', 'Consent not found');
    res.json({ consent: c });
  });

  /* POST /consent/:id/revoke { reason? } — owner revokes; cascades to forms, jobs, sessions, voice service. */
  r.post('/consent/:id/revoke', async (req, res) => {
    const c = repo.getConsent(req.params.id);
    if (!c || c.wallet !== req.wallet) throw new HttpError(404, 'not_found', 'Consent not found');
    const result = await revokeConsentCascade(deps, c.id, String((req.body && req.body.reason) || 'owner_revoked').slice(0, 500));
    res.json(result);
  });

  return r;
};

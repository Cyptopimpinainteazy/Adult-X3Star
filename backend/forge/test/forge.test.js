'use strict';
/* End-to-end Forge API tests: real server on a random port, :memory: DB, fake verifiers. */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

Object.assign(process.env, { FORGE_ADULT_ENABLED: '1', FORGE_INTERNAL_TOKEN: 'test-internal', FORGE_DEV_STUBS: '0', FORGE_MINER_ENROLL_TOKEN: 'test-enroll' });
const cfg = require('../src/config');
const { start } = require('../server.js');
const { createNode } = require('./nodeSigner');

/* Fake EIP-191 verifier: signature "sig:<address>" recovers <address>. Real path uses ethers.verifyMessage. */
const verifySignature = (_msg, sig) => String(sig).replace(/^sig:/, '');
const verifiers = {
  identity: { async verify({ providerToken }) { return { verificationId: `kyc_${providerToken}`, over18: providerToken !== 'minor' }; } },
  face: { async match({ livenessSelfie, photos }) { const other = livenessSelfie.includes(Buffer.from('OTHER')); return { live: true, scores: photos.map(() => (other ? 0.2 : 0.95)), model: 'fake-arcface' }; } },
  voice: { async match() { return { live: true, phraseMatched: true, score: 0.9, model: 'fake-ecapa' }; } }
};
const pinned = [];
const pinner = { async pinIpfs(m) { pinned.push(m); return 'bafytestcid'; }, async pinArweave() { return 'artesttx'; } };
const voiceCalls = [];
const voiceClient = { async revokeConsent(id) { voiceCalls.push(id); } };
const privateStore = { async put(_w, kind, buf) { return `test://${kind}/${crypto.createHash('sha256').update(buf).digest('hex')}`; }, async purge() {} };

let server, base;
const A = '0x' + 'a'.repeat(40), B = '0x' + 'b'.repeat(40), M = '0x' + 'c'.repeat(40);

function authHeaders(wallet) {
  const msg = `x3STAR Forge auth\nwallet: ${wallet}\nnonce: ${crypto.randomUUID()}\nissuedAt: ${Date.now()}`;
  return { 'x-wallet-address': wallet, 'x-wallet-message': Buffer.from(msg).toString('base64'), 'x-wallet-signature': `sig:${wallet}` };
}
async function call(wallet, method, url, body, form) {
  let payload;
  if (form) payload = form; else if (body !== undefined) payload = JSON.stringify(body);
  const headers = wallet === 'internal' ? { 'x-forge-internal-token': 'test-internal' }
    : wallet && wallet.headers ? wallet.headers(method, '/api/forge' + url, payload) // Cum Node identity
      : wallet ? authHeaders(wallet) : {};
  if (!form && body !== undefined) headers['content-type'] = 'application/json';
  const res = await fetch(base + '/api/forge' + url, { method, headers, body: payload });
  let data = null; try { data = await res.json(); } catch {}
  return { status: res.status, data };
}
const jpeg = (tag) => new Blob([Buffer.concat([Buffer.from('ffd8ffe0', 'hex'), Buffer.from(String(tag)), crypto.randomBytes(32)])], { type: 'image/jpeg' });
function photoForm(fields, { photos = [], selfie } = {}) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.append(k, typeof v === 'string' ? v : JSON.stringify(v));
  for (const p of photos) fd.append('photos', p, 'p.jpg');
  if (selfie) fd.append('livenessSelfie', selfie, 's.jpg');
  return fd;
}
async function onboard(wallet) {
  assert.equal((await call(wallet, 'POST', '/identity/verify', { providerToken: wallet })).status, 200);
  assert.equal((await call(wallet, 'POST', '/opt-in', { accept: true, termsVersion: cfg.OPT_IN_TERMS_VERSION })).status, 200);
}
const consentFields = { accept: 'true', consentTextVersion: cfg.CONSENT_TEXT_VERSION };

test.before(async () => { server = await start(0, '127.0.0.1', { dbFile: ':memory:', verifySignature, verifiers, pinner, voiceClient, privateStore }); base = `http://127.0.0.1:${server.address().port}`; });
test.after(async () => { await new Promise(r => server.close(r)); });

test('health is public; everything else needs a wallet signature', async () => {
  assert.equal((await call(null, 'GET', '/health')).data.ok, true);
  const r = await call(null, 'GET', '/forms');
  assert.equal(r.status, 401); assert.equal(r.data.error.code, 'wallet_auth_required');
  const internal = await call(A, 'GET', '/internal/consent/lc_x/check');
  assert.equal(internal.status, 401);
});

test('adult gate: 18+ verification, then explicit opt-in', async () => {
  assert.equal((await call(M, 'POST', '/identity/verify', { providerToken: 'minor' })).data.error.code, 'under_18');
  assert.equal((await call(M, 'GET', '/forms')).data.error.code, 'age_unverified');
  await call(A, 'POST', '/identity/verify', { providerToken: 'a' });
  assert.equal((await call(A, 'GET', '/forms')).data.error.code, 'opt_in_required');
  await onboard(A); await onboard(B);
  assert.equal((await call(A, 'GET', '/forms')).status, 200);
});

test('synthetic form: create, save versions, load, list, prompt policy', async () => {
  const c = await call(A, 'POST', '/forms', { name: 'Nyx', prompt: 'tall blue-skinned alien huntress, neon armor', morph: { species: 'alien', extraLimbs: 2, features: ['tail', 'glowing_eyes'], bust: 0.4 } });
  assert.equal(c.status, 201); assert.equal(c.data.form.kind, 'synthetic'); assert.ok(c.data.previewJobId);
  const id = c.data.form.id;
  const u = await call(A, 'PUT', `/forms/${id}`, { morph: { species: 'demon', features: ['horns', 'wings'] } });
  assert.equal(u.data.form.version, 2);
  assert.equal((await call(A, 'GET', `/forms/${id}?version=1`)).data.form.morph.species, 'alien');
  assert.equal((await call(A, 'GET', `/forms/${id}/versions`)).data.versions.length, 2);
  assert.equal((await call(A, 'GET', '/forms')).data.forms.length, 1);
  assert.equal((await call(B, 'GET', `/forms/${id}`)).status, 404); // wallet-gated
  assert.equal((await call(A, 'POST', '/forms', { name: 'x', prompt: 'a teen girl' })).data.error.code, 'prompt_minor');
  assert.equal((await call(A, 'POST', '/forms', { name: 'x', prompt: 'celebrity lookalike' })).data.error.code, 'prompt_real_person');
  assert.equal((await call(A, 'POST', '/forms', { name: 'x', prompt: 'p', kind: 'likeness' })).data.error.code, 'use_photo_route');
  assert.equal((await call(A, 'POST', '/forms', { name: 'x', prompt: 'robot', morph: { extraLimbs: 9 } })).status, 400);
});

test('mint pins hashes and pointers only', async () => {
  const c = await call(A, 'POST', '/forms', { name: 'Vex', prompt: 'chrome android dancer' });
  const m = await call(A, 'POST', `/forms/${c.data.form.id}/mint`, {});
  assert.equal(m.status, 200); assert.equal(m.data.tokenURI, 'ar://artesttx');
  assert.equal(m.data.metadata.transferable, false); assert.equal(m.data.metadata.ownerWallet, A);
  assert.ok(!JSON.stringify(pinned).match(/photos|livenessSelfie|embedding/));
});

let likenessConsentId, likenessFormId, photos;
test('likeness: own face only, consent required on every photo ingest', async () => {
  photos = Array.from({ length: 5 }, (_, i) => jpeg(`a${i}`));
  const noConsent = await call(A, 'POST', '/forms/from-photos', null, photoForm({ name: 'Me' }, { photos }));
  assert.equal(noConsent.status, 403); assert.equal(noConsent.data.error.code, 'consent_required');
  const few = await call(A, 'POST', '/consent/likeness', null, photoForm(consentFields, { photos: photos.slice(0, 3), selfie: jpeg('self') }));
  assert.equal(few.data.error.code, 'photo_count');
  const mismatch = await call(A, 'POST', '/consent/likeness', null, photoForm(consentFields, { photos, selfie: jpeg('OTHER') }));
  assert.equal(mismatch.status, 422); assert.equal(mismatch.data.error.code, 'face_mismatch');
  const ok = await call(A, 'POST', '/consent/likeness', null, photoForm(consentFields, { photos, selfie: jpeg('self') }));
  assert.equal(ok.status, 201); likenessConsentId = ok.data.consent.id;
  assert.equal(ok.data.consent.referencePhotoHashes.length, 5);
  const stolen = await call(B, 'POST', '/forms/from-photos', null, photoForm({ name: 'Not me', likenessConsentId }, { photos }));
  assert.equal(stolen.data.error.code, 'consent_not_owner');
  const f = await call(A, 'POST', '/forms/from-photos', null, photoForm({ name: 'Me', likenessConsentId, morph: { hips: 0.5 } }, { photos }));
  assert.equal(f.status, 201); assert.equal(f.data.form.kind, 'likeness'); likenessFormId = f.data.form.id;
  const newPhotos = await call(A, 'POST', '/forms/from-photos', null, photoForm({ name: 'Me2', likenessConsentId }, { photos: Array.from({ length: 5 }, (_, i) => jpeg(`n${i}`)) }));
  assert.equal(newPhotos.data.error.code, 'liveness_required');
});

test('voice consent, session, mid-stream switch, miner heartbeat, revocation cascade', async () => {
  const ch = await call(A, 'POST', '/consent/voice/challenge');
  assert.ok(ch.data.phrase);
  const fd = new FormData();
  fd.append('accept', 'true'); fd.append('consentTextVersion', cfg.CONSENT_TEXT_VERSION);
  fd.append('livenessAudio', new Blob([Buffer.from('RIFFxxxxWAVE')], { type: 'audio/wav' }), 'l.wav');
  fd.append('referenceClip', new Blob([Buffer.from('RIFFyyyyWAVE')], { type: 'audio/wav' }), 'r.wav');
  const vc = await call(A, 'POST', '/consent/voice', null, fd);
  assert.equal(vc.status, 201);
  const voiceConsentId = vc.data.consent.id;
  assert.equal((await call(A, 'POST', `/forms/${likenessFormId}/voice`, { voiceConsentId, voiceProfileId: 'vp_test1' })).status, 200);

  const synth = await call(A, 'POST', '/forms', { name: 'Alt', prompt: 'winged succubus, crimson skin', morph: { species: 'demon' } });
  const s = await call(A, 'POST', '/sessions', { formId: synth.data.form.id });
  assert.equal(s.status, 201); assert.equal(s.data.morphJob.queue, 'adult.morph.v1'); assert.equal(s.data.voiceJob, null);
  const sw = await call(A, 'POST', `/sessions/${s.data.session.id}/switch`, { formId: likenessFormId, transitionMs: 250 });
  assert.equal(sw.status, 200);

  const node = createNode();
  const nb = JSON.stringify({ publicKey: node.publicKeyB64, label: 't' });
  const reg = await fetch(base + '/api/forge/miner/nodes/register', { method: 'POST', body: nb, headers: { 'content-type': 'application/json', 'x-forge-enroll-token': 'test-enroll', ...node.headers('POST', '/api/forge/miner/nodes/register', nb) } });
  assert.equal(reg.status, 201);
  await call(node, 'PUT', '/miner/nodes/me/capabilities', { gpu: { name: 'RTX 4090', vram_gb: 24, compute_capability: '8.9' }, runners: ['morph.stream'] });
  await call(node, 'PUT', '/miner/nodes/me/queues', { queues: ['adult.morph.v1'], adultOptIn: true, termsVersion: cfg.ADULT_NODE_TERMS_VERSION });
  const pulled = await call(node, 'GET', '/miner/jobs/pull?queue=adult.morph.v1');
  assert.equal(pulled.data.job.jobId, s.data.morphJob.jobId);
  assert.ok(pulled.data.job.gpu.min_vram_gb >= 12);
  const hb = await call(node, 'POST', `/miner/jobs/${s.data.morphJob.jobId}/heartbeat`, {});
  assert.equal(hb.data.continue, true);
  assert.equal(hb.data.controls[0].type, 'switch_form');

  const chk = await call('internal', 'GET', `/internal/consent/${likenessConsentId}/check?wallet=${A}`);
  assert.equal(chk.data.valid, true);

  const rv = await call(A, 'POST', `/consent/${likenessConsentId}/revoke`, { reason: 'changed my mind' });
  assert.equal(rv.status, 200); assert.ok(rv.data.revokedForms.includes(likenessFormId));
  assert.ok(rv.data.cancelledJobs.includes(s.data.morphJob.jobId));
  const hb2 = await call(node, 'POST', `/miner/jobs/${s.data.morphJob.jobId}/heartbeat`, {});
  assert.equal(hb2.data.continue, false);
  assert.equal((await call(A, 'GET', `/forms/${likenessFormId}`)).status, 410);
  assert.equal((await call('internal', 'GET', `/internal/consent/${likenessConsentId}/check`)).data.code, 'consent_revoked');
  const reuse = await call(A, 'POST', '/forms/from-photos', null, photoForm({ name: 'Again', likenessConsentId }, { photos }));
  assert.equal(reuse.data.error.code, 'consent_revoked');

  await call(A, 'POST', `/consent/${voiceConsentId}/revoke`, {});
  assert.deepEqual(voiceCalls, [voiceConsentId]);
});

test('public takedown suspends likeness forms immediately', async () => {
  const fresh = Array.from({ length: 5 }, (_, i) => jpeg(`t${i}`));
  const c = await call(B, 'POST', '/consent/likeness', null, photoForm(consentFields, { photos: fresh, selfie: jpeg('selfB') }));
  const f = await call(B, 'POST', '/forms/from-photos', null, photoForm({ name: 'B', likenessConsentId: c.data.consent.id }, { photos: fresh }));
  const td = await call(null, 'POST', '/takedown', { formId: f.data.form.id, reason: 'my_likeness_without_consent', contact: 'x@example.com' });
  assert.equal(td.status, 202); assert.equal(td.data.action, 'suspended');
  assert.equal((await call(B, 'GET', `/forms/${f.data.form.id}`)).data.error.code, 'form_suspended');
});

'use strict';
/* Cum Node miner API: signed registration, adult queue opt-in, GPU gate, media, heartbeat, signed receipts. */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

Object.assign(process.env, { FORGE_ADULT_ENABLED: '1', FORGE_INTERNAL_TOKEN: 'test-internal', FORGE_DEV_STUBS: '0', FORGE_MINER_ENROLL_TOKEN: 'test-enroll' });
const cfg = require('../src/config');
const { createApp } = require('../src/app');
const { canonicalJson } = require('../src/middleware/nodeAuth');
const { createNode } = require('./nodeSigner');
const http = require('node:http');

const verifySignature = (_m, sig) => String(sig).replace(/^sig:/, '');
const verifiers = {
  identity: { async verify({ providerToken }) { return { verificationId: `kyc_${providerToken}`, over18: true }; } },
  face: { async match({ photos }) { return { live: true, scores: photos.map(() => 0.95), model: 'fake' }; } },
  voice: { async match() { return { live: true, phraseMatched: true, score: 0.9, model: 'fake' }; } }
};
const blobs = new Map();
const privateStore = { async put(w, k, buf) { const key = `t://${k}/${crypto.createHash('sha256').update(buf).digest('hex')}`; blobs.set(key, Buffer.from(buf)); return key; }, async get(key) { return blobs.get(key); }, async purge() {} };

let server, base;
const W = '0x' + 'd'.repeat(40);
const wallet = (w) => { const msg = `x3STAR Forge auth\nwallet: ${w}\nnonce: ${crypto.randomUUID()}\nissuedAt: ${Date.now()}`; return { 'x-wallet-address': w, 'x-wallet-message': Buffer.from(msg).toString('base64'), 'x-wallet-signature': `sig:${w}` }; };
async function req(who, method, url, body, extra = {}) {
  const payload = body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body);
  const headers = { ...(who && who.headers ? who.headers(method, '/api/forge' + url, typeof payload === 'string' ? payload : undefined) : who ? wallet(who) : {}), ...extra };
  if (typeof payload === 'string') headers['content-type'] = 'application/json';
  const res = await fetch(base + '/api/forge' + url, { method, headers, body: payload });
  const buf = Buffer.from(await res.arrayBuffer());
  let data = null; try { data = JSON.parse(buf.toString()); } catch {}
  return { status: res.status, data, buf, headers: res.headers };
}
const register = (node, token = 'test-enroll') => req(node, 'POST', '/miner/nodes/register', { publicKey: node.publicKeyB64, label: 'n' }, { 'x-forge-enroll-token': token });
async function readyNode(vram, runners) {
  const n = createNode();
  assert.equal((await register(n)).status, 201);
  await req(n, 'PUT', '/miner/nodes/me/capabilities', { gpu: { name: 'GPU', vram_gb: vram, compute_capability: '8.9' }, runners });
  assert.equal((await req(n, 'PUT', '/miner/nodes/me/queues', { queues: ['adult.forge-preview.v1', 'adult.morph.v1'], adultOptIn: true, termsVersion: cfg.ADULT_NODE_TERMS_VERSION })).status, 200);
  return n;
}

test.before(async () => {
  server = http.createServer(createApp({ dbFile: ':memory:', verifySignature, verifiers, privateStore, voiceClient: null }));
  await new Promise(r => server.listen(0, '127.0.0.1', r)); base = `http://127.0.0.1:${server.address().port}`;
  await req(W, 'POST', '/identity/verify', { providerToken: 'w' });
  await req(W, 'POST', '/opt-in', { accept: true, termsVersion: cfg.OPT_IN_TERMS_VERSION });
});
test.after(() => new Promise(r => server.close(r)));

test('registration needs the enrollment token and proof of key possession', async () => {
  const n = createNode();
  assert.equal((await register(n, 'wrong')).status, 401);
  const other = createNode();
  const forged = await req(other, 'POST', '/miner/nodes/register', { publicKey: n.publicKeyB64 }, { 'x-forge-enroll-token': 'test-enroll' });
  assert.equal(forged.data.error.code, 'node_id_mismatch');
  assert.equal((await register(n)).status, 201);
  assert.equal((await register(n)).status, 200); // idempotent
  assert.equal((await req(n, 'GET', '/miner/nodes/me')).data.node.id, n.id);
  const unsigned = await fetch(base + '/api/forge/miner/nodes/me', { headers: { 'x-node-id': n.id } });
  assert.equal(unsigned.status, 401);
});

test('adult queues need explicit operator opt-in; unknown queues rejected', async () => {
  const n = createNode(); await register(n);
  assert.equal((await req(n, 'PUT', '/miner/nodes/me/queues', { queues: ['adult.morph.v1'] })).data.error.code, 'adult_opt_in_required');
  assert.equal((await req(n, 'PUT', '/miner/nodes/me/queues', { queues: ['marketplace.v1'] })).status, 400);
  assert.equal((await req(n, 'GET', '/miner/jobs/pull?queue=adult.morph.v1')).data.error.code, 'queue_not_opted_in');
});

test('GPU gate, media, heartbeat, signed receipt (unverified, no payout)', async () => {
  const photos = new FormData();
  photos.append('accept', 'true'); photos.append('consentTextVersion', cfg.CONSENT_TEXT_VERSION);
  const imgs = Array.from({ length: 5 }, (_, i) => Buffer.concat([Buffer.from('ffd8ffe0', 'hex'), Buffer.from(`m${i}`), crypto.randomBytes(16)]));
  for (const b of imgs) photos.append('photos', new Blob([b], { type: 'image/jpeg' }), 'p.jpg');
  photos.append('livenessSelfie', new Blob([imgs[0]], { type: 'image/jpeg' }), 's.jpg');
  const lc = (await req(W, 'POST', '/consent/likeness', photos)).data.consent;
  const fd = new FormData(); fd.append('name', 'Me'); fd.append('likenessConsentId', lc.id);
  for (const b of imgs) fd.append('photos', new Blob([b], { type: 'image/jpeg' }), 'p.jpg');
  const form = (await req(W, 'POST', '/forms/from-photos', fd)).data.form;
  const sess = (await req(W, 'POST', '/sessions', { formId: form.id })).data;

  const small = await readyNode(12, ['morph.stream', 'forge.preview']);
  assert.equal((await req(small, 'GET', '/miner/jobs/pull?queue=adult.morph.v1')).status, 204); // 16 GB job, 12 GB card
  const big = await readyNode(24, ['morph.stream', 'forge.preview']);
  const pulled = (await req(big, 'GET', '/miner/jobs/pull?queue=adult.morph.v1')).data.job;
  assert.equal(pulled.jobId, sess.morphJob.jobId);
  assert.ok(pulled.inputs.media.length === 5 && !('key' in pulled.inputs.media[0])); // keys never leave Forge

  const m = pulled.inputs.media[0];
  const media = await req(big, 'GET', `/miner/jobs/${pulled.jobId}/media?name=${encodeURIComponent(m.name)}`);
  assert.equal(media.status, 200);
  assert.equal(crypto.createHash('sha256').update(media.buf).digest('hex'), m.sha256);
  assert.equal((await req(small, 'GET', `/miner/jobs/${pulled.jobId}/media?name=${encodeURIComponent(m.name)}`)).status, 404); // not assigned

  assert.equal((await req(big, 'POST', `/miner/jobs/${pulled.jobId}/heartbeat`, { state: 'running' })).data.continue, true);

  const resultHash = crypto.createHash('sha256').update('frames').digest('hex');
  const receipt = { v: 1, jobId: pulled.jobId, nodeId: big.id, kind: pulled.kind, resultHash, outputs: [], startedAt: Date.now() - 1000, finishedAt: Date.now(), devMode: false };
  const tampered = await req(big, 'POST', `/miner/jobs/${pulled.jobId}/result`, { resultHash, receipt: { ...receipt, finishedAt: 1 }, signature: big.signDetached(canonicalJson(receipt)) });
  assert.equal(tampered.data.error.code, 'bad_receipt_signature');
  const ok = await req(big, 'POST', `/miner/jobs/${pulled.jobId}/result`, { resultHash, receipt, signature: big.signDetached(canonicalJson(receipt)) });
  assert.equal(ok.status, 200); assert.equal(ok.data.verification, 'unverified'); assert.equal(ok.data.payout, null);
  assert.equal((await req(big, 'POST', `/miner/jobs/${pulled.jobId}/heartbeat`, {})).data.continue, false);
});

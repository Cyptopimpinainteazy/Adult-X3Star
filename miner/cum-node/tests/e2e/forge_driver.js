'use strict';
/* Creator-side driver for the e2e test: signs real EIP-191 wallet auth (ethers from backend/forge/node_modules)
   against a real Forge running with FORGE_DEV_STUBS=1. Prints one JSON line.
   node forge_driver.js <baseUrl> synthetic | likeness | switch <sessionId> <formId> | revoke <consentId> */
const path = require('node:path');
const crypto = require('node:crypto');
const { Wallet } = require(path.resolve(__dirname, '../../../../backend/forge/node_modules/ethers'));

const [base, cmd, ...args] = process.argv.slice(2);
const wallet = new Wallet('0x' + crypto.createHash('sha256').update('cum-node-e2e-creator').digest('hex'));
const addr = wallet.address.toLowerCase();

async function call(method, url, body) {
  const msg = `x3STAR Forge auth\nwallet: ${addr}\nnonce: ${crypto.randomUUID()}\nissuedAt: ${Date.now()}`;
  const headers = { 'x-wallet-address': addr, 'x-wallet-message': Buffer.from(msg).toString('base64'), 'x-wallet-signature': await wallet.signMessage(msg) };
  let payload = body;
  if (body && !(body instanceof FormData)) { headers['content-type'] = 'application/json'; payload = JSON.stringify(body); }
  const res = await fetch(`${base}/api/forge${url}`, { method, headers, body: payload });
  const data = await res.json().catch(() => null);
  if (res.status >= 400) throw new Error(`${method} ${url} -> ${res.status} ${JSON.stringify(data)}`);
  return data;
}
async function onboard() {
  await call('POST', '/identity/verify', { providerToken: 'e2e' });
  await call('POST', '/opt-in', { accept: true, termsVersion: 'adult-features/2026-11' });
}
const jpeg = (i) => new Blob([Buffer.concat([Buffer.from('ffd8ffe0', 'hex'), Buffer.from(`e2e-photo-${i}-`.repeat(40))])], { type: 'image/jpeg' });

(async () => {
  let out;
  if (cmd === 'synthetic') {
    await onboard();
    const r = await call('POST', '/forms', { name: 'Nyx', prompt: 'blue-skinned alien huntress', morph: { species: 'alien', extraLimbs: 2 } });
    out = { formId: r.form.id, previewJobId: r.previewJobId };
  } else if (cmd === 'likeness') {
    await onboard();
    const fd = new FormData(); fd.append('accept', 'true'); fd.append('consentTextVersion', 'likeness-voice-consent/2026-11');
    for (let i = 0; i < 5; i++) fd.append('photos', jpeg(i), 'p.jpg');
    fd.append('livenessSelfie', jpeg('selfie'), 's.jpg');
    const consent = (await call('POST', '/consent/likeness', fd)).consent;
    const ff = new FormData(); ff.append('name', 'Me'); ff.append('likenessConsentId', consent.id);
    for (let i = 0; i < 5; i++) ff.append('photos', jpeg(i), 'p.jpg');
    const form = (await call('POST', '/forms/from-photos', ff)).form;
    const s = await call('POST', '/sessions', { formId: form.id });
    out = { consentId: consent.id, formId: form.id, sessionId: s.session.id, morphJobId: s.morphJob.jobId };
  } else if (cmd === 'switch') {
    out = await call('POST', `/sessions/${args[0]}/switch`, { formId: args[1], transitionMs: 300 });
  } else if (cmd === 'revoke') {
    out = await call('POST', `/consent/${args[0]}/revoke`, { reason: 'e2e' });
  } else throw new Error(`unknown command ${cmd}`);
  process.stdout.write(JSON.stringify(out) + '\n');
})().catch((e) => { process.stderr.write(String(e.stack || e) + '\n'); process.exit(1); });

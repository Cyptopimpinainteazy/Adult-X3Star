'use strict';
/* Test helper: an Ed25519 Cum Node identity that signs requests exactly like cum_node/identity.py. */
const crypto = require('node:crypto');

function createNode() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const raw = publicKey.export({ format: 'der', type: 'spki' }).subarray(12);
  const publicKeyB64 = raw.toString('base64');
  const id = 'cn_' + crypto.createHash('sha256').update(raw).digest('hex').slice(0, 32);
  function headers(method, path, body) {
    const ts = String(Date.now()); const nonce = crypto.randomUUID();
    const bodySha = crypto.createHash('sha256').update(body || '').digest('hex');
    const msg = ['CUMNODE-V1', method, path, ts, nonce, bodySha].join('\n');
    return { 'x-node-id': id, 'x-node-timestamp': ts, 'x-node-nonce': nonce, 'x-node-signature': crypto.sign(null, Buffer.from(msg), privateKey).toString('base64') };
  }
  const signDetached = (s) => crypto.sign(null, Buffer.from(s), privateKey).toString('base64');
  return { id, publicKeyB64, headers, signDetached };
}

module.exports = { createNode };

'use strict';
/* Cum Node request signing (Ed25519).
 *
 * Every miner request carries:
 *   X-Node-Id         cn_<sha256(raw pubkey) hex, first 32 chars>
 *   X-Node-Timestamp  ms epoch (must be within NODE_SIG_MAX_AGE_MS)
 *   X-Node-Nonce      random, single use
 *   X-Node-Signature  base64 Ed25519 signature over:
 *
 *     CUMNODE-V1\n<METHOD>\n<originalUrl incl. query>\n<timestamp>\n<nonce>\n<sha256 hex of raw body>
 *
 * Mirrors miner/cum-node/cum_node/identity.py. Registration proves key possession with the same
 * scheme (verified against the public key in the body) plus the operator enrollment token.
 */
const crypto = require('node:crypto');
const cfg = require('../config');
const { HttpError } = require('../errors');

const SPKI_ED25519_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');

function publicKeyFromRaw(b64) {
  const raw = Buffer.from(String(b64 || ''), 'base64');
  if (raw.length !== 32) throw new HttpError(400, 'bad_public_key', 'publicKey must be a base64 raw 32-byte Ed25519 key');
  return crypto.createPublicKey({ key: Buffer.concat([SPKI_ED25519_PREFIX, raw]), format: 'der', type: 'spki' });
}
const nodeIdFor = (b64) => 'cn_' + crypto.createHash('sha256').update(Buffer.from(b64, 'base64')).digest('hex').slice(0, 32);
const sha256hex = (buf) => crypto.createHash('sha256').update(buf || Buffer.alloc(0)).digest('hex');

function signedMessage(req) {
  return ['CUMNODE-V1', req.method.toUpperCase(), req.originalUrl, req.get('x-node-timestamp'), req.get('x-node-nonce'), sha256hex(req.rawBody)].join('\n');
}

/** Verify the signature headers against a given public key (base64 raw). Throws HttpError. */
function verifyNodeSignature(req, repo, publicKeyB64) {
  const ts = Number(req.get('x-node-timestamp')); const nonce = req.get('x-node-nonce'); const sig = req.get('x-node-signature');
  if (!ts || !nonce || !sig) throw new HttpError(401, 'node_auth_required', 'Signed node request required');
  if (Math.abs(Date.now() - ts) > cfg.NODE_SIG_MAX_AGE_MS) throw new HttpError(401, 'node_auth_expired', 'Request timestamp out of range');
  let ok = false;
  try { ok = crypto.verify(null, Buffer.from(signedMessage(req)), publicKeyFromRaw(publicKeyB64), Buffer.from(sig, 'base64')); } catch (e) { if (e instanceof HttpError) throw e; }
  if (!ok) throw new HttpError(401, 'bad_node_signature', 'Node signature invalid');
  if (!repo.useNonce(`node:${nonce}`, cfg.NODE_SIG_MAX_AGE_MS * 2)) throw new HttpError(401, 'nonce_reused', 'Nonce already used');
}

function createNodeAuth(repo) {
  return function nodeAuth(req, _res, next) {
    const node = repo.getNode(String(req.get('x-node-id') || ''));
    if (!node) return next(new HttpError(401, 'unknown_node', 'Register this node first'));
    if (node.status !== 'active') return next(new HttpError(403, 'node_suspended', 'Node is suspended'));
    try { verifyNodeSignature(req, repo, node.publicKey); } catch (e) { return next(e); }
    repo.touchNode(node.id);
    req.node = node;
    next();
  };
}

/** Verify an Ed25519 signature over canonical JSON (receipts). */
function verifyDetached(publicKeyB64, message, sigB64) {
  try { return crypto.verify(null, Buffer.from(message), publicKeyFromRaw(publicKeyB64), Buffer.from(String(sigB64 || ''), 'base64')); } catch { return false; }
}

/** Canonical JSON: sorted keys, no whitespace. Receipts must contain only strings, integers, booleans,
    null, arrays and objects (no floats) so Python and JS serialise identically. */
function canonicalJson(v) {
  if (v === null || typeof v !== 'object') {
    if (typeof v === 'number' && !Number.isInteger(v)) throw new HttpError(400, 'bad_receipt', 'Receipts may not contain floats');
    return JSON.stringify(v);
  }
  if (Array.isArray(v)) return '[' + v.map(canonicalJson).join(',') + ']';
  return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + canonicalJson(v[k])).join(',') + '}';
}

module.exports = { createNodeAuth, verifyNodeSignature, verifyDetached, canonicalJson, nodeIdFor, publicKeyFromRaw, sha256hex };

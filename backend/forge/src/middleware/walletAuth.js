'use strict';
/* Signature-based wallet auth (EIP-191 personal_sign).
 *
 * Client signs exactly:
 *   x3STAR Forge auth
 *   wallet: 0xabc...
 *   nonce: <uuid>
 *   issuedAt: <ms epoch>
 * and sends X-Wallet-Address, X-Wallet-Message (base64 of the message), X-Wallet-Signature.
 * Each nonce is single-use (auth_nonces table). TODO(prod): SIWE (EIP-4361) sessions.
 */
const cfg = require('../config');
const { HttpError } = require('../errors');

function defaultVerifier(message, signature) {
  let ethers;
  try { ethers = require('ethers'); } catch { throw new HttpError(501, 'not_implemented', 'Wallet signature verification needs the optional "ethers" dependency'); }
  return ethers.verifyMessage(message, signature);
}

function parseMessage(msg) {
  const out = {};
  for (const line of String(msg).split('\n')) { const i = line.indexOf(': '); if (i > 0) out[line.slice(0, i).trim()] = line.slice(i + 2).trim(); }
  return out;
}

function createWalletAuth(repo, { verifySignature = defaultVerifier } = {}) {
  return function walletAuth(req, _res, next) {
    const address = String(req.get('x-wallet-address') || '').toLowerCase();
    const msgB64 = req.get('x-wallet-message'); const signature = req.get('x-wallet-signature');
    if (!/^0x[0-9a-f]{40}$/.test(address) || !msgB64 || !signature) return next(new HttpError(401, 'wallet_auth_required', 'Sign the Forge auth message with your wallet'));
    const message = Buffer.from(msgB64, 'base64').toString('utf8');
    const f = parseMessage(message); const issuedAt = Number(f.issuedAt);
    if (!message.startsWith('x3STAR Forge auth\n')) return next(new HttpError(401, 'bad_auth_message', 'Unrecognised auth message'));
    if (String(f.wallet || '').toLowerCase() !== address) return next(new HttpError(401, 'wallet_mismatch', 'Message wallet does not match header'));
    if (!issuedAt || Math.abs(Date.now() - issuedAt) > cfg.AUTH_MAX_AGE_MS) return next(new HttpError(401, 'auth_expired', 'Auth message expired'));
    let recovered;
    try { recovered = String(verifySignature(message, signature) || '').toLowerCase(); } catch (e) { return next(e instanceof HttpError ? e : new HttpError(401, 'bad_signature', 'Invalid signature')); }
    if (recovered !== address) return next(new HttpError(401, 'bad_signature', 'Signature does not match wallet'));
    if (!f.nonce || !repo.useNonce(f.nonce, cfg.AUTH_MAX_AGE_MS * 2)) return next(new HttpError(401, 'nonce_reused', 'Nonce already used'));
    req.wallet = address;
    next();
  };
}

/* Service-to-service auth: voice service and miner workers. */
function internalAuth(req, _res, next) {
  if (!cfg.INTERNAL_TOKEN || req.get('x-forge-internal-token') !== cfg.INTERNAL_TOKEN) return next(new HttpError(401, 'internal_auth_required', 'Internal token required'));
  next();
}

module.exports = { createWalletAuth, internalAuth, parseMessage };

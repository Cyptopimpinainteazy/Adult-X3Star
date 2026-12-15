'use strict';
/* Cum Node miner API (all Ed25519-signed, see middleware/nodeAuth.js).
 *   POST /miner/nodes/register        enrollment token + proof of key possession
 *   PUT  /miner/nodes/me/capabilities advertise GPU / runners
 *   PUT  /miner/nodes/me/queues       opt in to adult.* queues (explicit operator terms)
 *   GET  /miner/jobs/pull?queue=      server-side GPU gate + consent check
 *   POST /miner/jobs/:id/heartbeat    <= every 2 s; consent re-check; returns controls
 *   GET  /miner/jobs/:id/media?name=  job-scoped consented media (bytes), assigned node only
 *   POST /miner/jobs/:id/release      decline an assigned job (requeue)
 *   POST /miner/jobs/:id/ack          confirm stop / control applied (+ temp media wiped)
 *   POST /miner/jobs/:id/result       resultHash + signed receipt, stored UNVERIFIED (no payouts)
 */
const express = require('express');
const cfg = require('../config');
const { HttpError, bad } = require('../errors');
const { checkConsent } = require('../consent/consentCheck');
const { verifyNodeSignature, verifyDetached, canonicalJson, nodeIdFor, publicKeyFromRaw } = require('../middleware/nodeAuth');

const ADULT_QUEUES = Object.values(cfg.QUEUES);
const KINDS = ['forge.preview', 'morph.keyframe', 'morph.stream', 'voice.enroll', 'voice.stream'];
const kindOf = (cid) => (cid.startsWith('lc_') ? 'likeness' : 'voice');

module.exports = function minerRoutes(deps, nodeAuth) {
  const { repo, queue, privateStore } = deps;
  const r = express.Router();

  r.post('/nodes/register', (req, res) => {
    if (!cfg.MINER_ENROLL_TOKEN || req.get('x-forge-enroll-token') !== cfg.MINER_ENROLL_TOKEN) throw new HttpError(401, 'enroll_token_required', 'Operator enrollment token required');
    const publicKey = String((req.body && req.body.publicKey) || '');
    publicKeyFromRaw(publicKey);
    const id = nodeIdFor(publicKey);
    if (req.get('x-node-id') !== id) throw new HttpError(400, 'node_id_mismatch', `X-Node-Id must be ${id}`);
    verifyNodeSignature(req, repo, publicKey); // proves possession of the private key
    const existing = repo.getNode(id);
    const node = existing || repo.registerNode(id, publicKey, String((req.body && req.body.label) || '').slice(0, 80));
    res.status(existing ? 200 : 201).json({ node: { id: node.id, status: node.status, queues: node.queues }, heartbeatIntervalMs: cfg.HEARTBEAT_INTERVAL_MS });
  });

  r.use(nodeAuth);

  r.get('/nodes/me', (req, res) => res.json({ node: { ...req.node, publicKey: undefined } }));

  r.put('/nodes/me/capabilities', (req, res) => {
    const b = req.body || {}; const g = b.gpu || null;
    const caps = {
      gpu: g ? { name: String(g.name || 'unknown').slice(0, 80), vram_gb: Number(g.vram_gb) || 0, compute_capability: String(g.compute_capability || '0.0'), cuda: g.cuda ? String(g.cuda) : null, count: Number(g.count) || 1 } : null,
      dev: b.dev === true,
      runners: Array.isArray(b.runners) ? b.runners.filter(k => KINDS.includes(k)) : [],
      software: typeof b.software === 'object' && b.software ? b.software : {},
      version: String(b.version || '').slice(0, 40)
    };
    if (caps.dev && !cfg.DEV_STUBS) caps.dev = false; // dev nodes are only honoured in dev-stub deployments
    res.json({ node: { id: req.node.id, capabilities: repo.setNodeCapabilities(req.node.id, caps).capabilities } });
  });

  /* PUT /nodes/me/queues { queues: [...], adultOptIn: true, termsVersion } */
  r.put('/nodes/me/queues', (req, res) => {
    const b = req.body || {};
    const queues = Array.isArray(b.queues) ? [...new Set(b.queues.map(String))] : [];
    const unknown = queues.filter(q => !ADULT_QUEUES.includes(q));
    if (unknown.length) throw bad(`unknown queue(s): ${unknown.join(', ')}. Forge only serves ${ADULT_QUEUES.join(', ')}`);
    const adult = queues.some(q => q.startsWith('adult.'));
    if (adult && (b.adultOptIn !== true || b.termsVersion !== cfg.ADULT_NODE_TERMS_VERSION)) {
      throw new HttpError(403, 'adult_opt_in_required', `adult.* queues need adultOptIn: true and termsVersion ${cfg.ADULT_NODE_TERMS_VERSION}`);
    }
    const node = repo.setNodeQueues(req.node.id, queues, adult, b.termsVersion);
    res.json({ node: { id: node.id, queues: node.queues, adultOptInAt: node.adultOptInAt } });
  });

  r.get('/jobs/pull', (req, res) => {
    const q = String(req.query.queue || '');
    if (!req.node.queues.includes(q)) throw new HttpError(403, 'queue_not_opted_in', `Node is not opted in to ${q}`);
    const job = queue.pull(q, req.node);
    if (!job) return res.status(204).end();
    for (const cid of queue.consentIds(job.jobId)) {
      if (!checkConsent(repo, cid, { kind: kindOf(cid) }).ok) { queue.cancelByConsent(cid, 'consent_invalid_at_pull'); return res.status(204).end(); }
    }
    res.json({ job, heartbeatIntervalMs: cfg.HEARTBEAT_INTERVAL_MS });
  });

  function assignedJob(req) {
    const job = queue.get(req.params.id);
    if (!job || job.minerId !== req.node.id) throw new HttpError(404, 'not_found', 'Job not found for this node');
    return job;
  }
  function consentProblem(job) {
    for (const cid of queue.consentIds(job.jobId)) {
      const chk = checkConsent(repo, cid, { kind: kindOf(cid) });
      if (!chk.ok) return chk.code;
    }
    return null;
  }

  /* POST /jobs/:id/heartbeat { state?, progress? } -> { continue, reason?, controls[], intervalMs } */
  r.post('/jobs/:id/heartbeat', (req, res) => {
    const job = assignedJob(req);
    if (job.status !== 'running') return res.json({ continue: false, reason: job.cancelReason || job.status, controls: [], intervalMs: cfg.HEARTBEAT_INTERVAL_MS });
    const problem = consentProblem(job);
    if (problem) { queue.cancelByConsent(queue.consentIds(job.jobId).find(c => !checkConsent(repo, c, { kind: kindOf(c) }).ok), problem); return res.json({ continue: false, reason: problem, controls: [], intervalMs: cfg.HEARTBEAT_INTERVAL_MS }); }
    queue.heartbeat(job.jobId);
    res.json({ continue: true, controls: queue.drainControls(job.jobId), intervalMs: cfg.HEARTBEAT_INTERVAL_MS });
  });

  /* GET /jobs/:id/media?name=... — bytes of one consented input. Re-checks consent on every fetch. */
  r.get('/jobs/:id/media', async (req, res) => {
    const job = assignedJob(req);
    if (job.status !== 'running') throw new HttpError(410, 'job_not_running', `Job is ${job.status}`);
    const problem = consentProblem(job);
    if (problem) throw new HttpError(410, problem, 'Consent no longer valid');
    const m = (queue.rawInputs(job.jobId).media || []).find(x => x.name === String(req.query.name || ''));
    if (!m) throw new HttpError(404, 'not_found', 'No such media on this job');
    const buf = await privateStore.get(m.key);
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('X-Content-SHA256', m.sha256 || '');
    res.setHeader('Cache-Control', 'no-store');
    res.end(buf);
  });

  /* POST /jobs/:id/release { reason } — node declines a job it was assigned (e.g. local VRAM gate); job is requeued. */
  r.post('/jobs/:id/release', (req, res) => {
    const job = assignedJob(req);
    if (job.status === 'running') queue.release(job.jobId);
    res.json({ ok: true, status: queue.get(job.jobId).status });
  });

  /* POST /jobs/:id/ack { type: 'stopped'|'control', seq?, reason?, wiped? } */
  r.post('/jobs/:id/ack', (req, res) => {
    const job = assignedJob(req); const b = req.body || {};
    if (b.type === 'stopped') queue.ackStop(job.jobId, String(b.reason || '').slice(0, 120), b.wiped === true);
    else if (b.type !== 'control') throw bad('type must be stopped or control');
    res.json({ ok: true });
  });

  /* POST /jobs/:id/result { resultHash, receipt, signature, error? } */
  r.post('/jobs/:id/result', (req, res) => {
    const job = assignedJob(req); const b = req.body || {};
    if (job.status !== 'running') throw new HttpError(409, 'job_not_running', `Job is ${job.status}; result rejected`);
    const rc = b.receipt || {};
    if (!/^[0-9a-f]{64}$/.test(String(b.resultHash || ''))) throw bad('resultHash must be sha256 hex');
    if (rc.jobId !== job.jobId || rc.nodeId !== req.node.id || rc.resultHash !== b.resultHash || rc.kind !== job.kind) throw bad('receipt does not match job/node/resultHash', 'bad_receipt');
    const canon = canonicalJson(rc);
    if (!verifyDetached(req.node.publicKey, canon, b.signature)) throw new HttpError(401, 'bad_receipt_signature', 'Receipt signature invalid');
    const problem = consentProblem(job);
    if (problem) throw new HttpError(410, problem, 'Consent no longer valid; result discarded');
    repo.insertReceipt({ jobId: job.jobId, nodeId: req.node.id, resultHash: b.resultHash, receipt: canon, signature: b.signature, error: b.error ? String(b.error).slice(0, 500) : null });
    queue.markSubmitted(job.jobId, !b.error);
    /* NO PAYOUT HERE. Receipts stay 'unverified' until an independent verifier re-derives or spot-checks
       the work (TODO: coordinator verification service). */
    res.json({ ok: true, verification: 'unverified', payout: null });
  });

  return r;
};

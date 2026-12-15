'use strict';
/* Separate adult job queues for Cum Node miners (adult.* in config.QUEUES).
   Miners opt in to adult.* queues in their node config and run them in a separate worker
   container from marketplace compute jobs. Persisted in forge.db `jobs`.
   Production: Redis Streams / NATS JetStream with one stream per queue. */
const crypto = require('node:crypto');
const cfg = require('../config');
const { j, pj } = require('../db');

/* GPU requirement presets per job kind (consumer GPUs, open-source 2025 stacks). */
const GPU_REQUIREMENTS = {
  'morph.keyframe': { min_vram_gb: 12, min_compute_capability: '8.6', cuda: '12.1', est_runtime_s: 8 },  // keyframe tier only (ComfyUI)
  'forge.preview': { min_vram_gb: 12, min_compute_capability: '8.6', cuda: '12.1', est_runtime_s: 20 }, // SDXL + InstantID + ControlNet
  'morph.stream': { min_vram_gb: 16, min_compute_capability: '8.6', cuda: '12.1', est_runtime_s: 0 },   // LivePortrait + face swap, realtime
  'voice.enroll': { min_vram_gb: 6, min_compute_capability: '7.5', cuda: '12.1', est_runtime_s: 5 },
  'voice.stream': { min_vram_gb: 8, min_compute_capability: '7.5', cuda: '12.1', est_runtime_s: 0 }     // XTTS-v2 streaming
};

function signConsentToken(consentId, kind, expiresAt) {
  const body = `${consentId}.${kind}.${expiresAt}`;
  const mac = crypto.createHmac('sha256', cfg.INTERNAL_TOKEN || 'dev-only').update(body).digest('hex');
  return `${body}.${mac}`;
}

/* Media keys never leave Forge: miners see {name, sha256} and fetch bytes via the signed media route. */
function publicInputs(inputs) {
  if (!inputs || !Array.isArray(inputs.media)) return inputs || {};
  return { ...inputs, media: inputs.media.map(m => ({ name: m.name, sha256: m.sha256 })) };
}
function jobOut(r) {
  return r && { jobId: r.id, queue: r.queue, kind: r.kind, gpu: pj(r.gpu), consentRef: pj(r.consent_ref), inputs: publicInputs(pj(r.inputs, {})), status: r.status, cancelReason: r.cancel_reason, minerId: r.miner_id, deadline: r.deadline, createdAt: r.created_at };
}

/* Does a node's advertised capability meet a job's GPU minimums? Dev nodes pass only in FORGE_DEV_STUBS mode. */
function meetsGpu(caps, req) {
  if (!req) return false;
  if (caps && caps.dev && cfg.DEV_STUBS) return true;
  const g = caps && caps.gpu; if (!g) return false;
  const cc = (s) => String(s || '0.0').split('.').map(Number);
  const [a1, a2] = cc(g.compute_capability); const [b1, b2] = cc(req.min_compute_capability);
  return Number(g.vram_gb) >= req.min_vram_gb && (a1 > b1 || (a1 === b1 && (a2 || 0) >= (b2 || 0)));
}

function createQueue({ get, all, run }) {
  const q = {
    /** consentRefs: [{consentId, kind}] — every likeness/voice consent the job touches. */
    enqueue(queue, kind, { inputs, formId = null, consentRefs = [], ttlMs = 3600000 }) {
      const id = `job_${crypto.randomUUID()}`; const t = Date.now(); const exp = t + ttlMs;
      const primary = consentRefs[0] ? { ...consentRefs[0], expiresAt: exp, token: signConsentToken(consentRefs[0].consentId, consentRefs[0].kind, exp) } : null;
      run('INSERT INTO jobs (id, queue, kind, gpu, consent_ref, inputs, form_id, consent_ids, deadline, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
        id, queue, kind, j(GPU_REQUIREMENTS[kind]), primary ? j(primary) : null, j(inputs), formId, j(consentRefs.map(c => c.consentId)), exp, t);
      return q.get(id);
    },
    get: (id) => jobOut(get('SELECT * FROM jobs WHERE id = ?', id)),
    /** Assign the oldest queued job in `queue` that this node can run (GPU gate + runner kinds). */
    pull(queue, node) {
      const caps = (node && node.capabilities) || {};
      const rows = all("SELECT * FROM jobs WHERE queue = ? AND status = 'queued' AND deadline > ? ORDER BY created_at LIMIT 50", queue, Date.now());
      const r = rows.find(x => meetsGpu(caps, pj(x.gpu)) && (!Array.isArray(caps.runners) || caps.runners.includes(x.kind)));
      if (!r) return null;
      const t = Date.now();
      const res = run("UPDATE jobs SET status = 'running', miner_id = ?, started_at = ?, last_heartbeat = ? WHERE id = ? AND status = 'queued'", node.id, t, t, r.id);
      return res.changes ? q.get(r.id) : null;
    },
    addMedia(id, media) {
      const inputs = q.rawInputs(id); const have = new Set((inputs.media || []).map(m => m.name));
      inputs.media = [...(inputs.media || []), ...media.filter(m => !have.has(m.name))];
      run('UPDATE jobs SET inputs = ? WHERE id = ?', j(inputs), id);
    },
    rawInputs: (id) => pj((get('SELECT inputs FROM jobs WHERE id = ?', id) || {}).inputs, {}),
    release: (id) => run("UPDATE jobs SET status = 'queued', miner_id = NULL, started_at = NULL WHERE id = ? AND status = 'running'", id),
    heartbeat: (id) => run('UPDATE jobs SET last_heartbeat = ? WHERE id = ?', Date.now(), id),
    ackStop: (id, reason, wiped) => run('UPDATE jobs SET acked_at = ?, ack_reason = ?, wiped = ? WHERE id = ?', Date.now(), reason || null, wiped ? 1 : 0, id),
    markSubmitted: (id, ok) => run("UPDATE jobs SET status = ? WHERE id = ? AND status = 'running'", ok ? 'submitted' : 'failed', id),
    ackInfo(id) { const r = get('SELECT acked_at, ack_reason, wiped FROM jobs WHERE id = ?', id); return r && { ackedAt: r.acked_at, reason: r.ack_reason, wiped: r.wiped === 1 }; },
    addConsent(jobId, consentId) {
      const r = get('SELECT consent_ids FROM jobs WHERE id = ?', jobId); if (!r) return;
      const ids = new Set(pj(r.consent_ids, [])); ids.add(consentId);
      run('UPDATE jobs SET consent_ids = ? WHERE id = ?', j([...ids]), jobId);
    },
    consentIds: (jobId) => pj((get('SELECT consent_ids FROM jobs WHERE id = ?', jobId) || {}).consent_ids, []),
    control(jobId, message) { run('INSERT INTO job_controls (job_id, message, created_at) VALUES (?,?,?)', jobId, j(message), Date.now()); },
    drainControls(jobId) {
      const rows = all('SELECT * FROM job_controls WHERE job_id = ? ORDER BY id', jobId);
      run('DELETE FROM job_controls WHERE job_id = ?', jobId);
      return rows.map(r => ({ ...pj(r.message, {}), seq: r.id, at: r.created_at }));
    },
    _cancel(rows, reason) {
      const ids = [];
      for (const r of rows) { run("UPDATE jobs SET status = 'cancelled', cancel_reason = ? WHERE id = ?", reason, r.id); ids.push(r.id); }
      return ids;
    },
    cancelByConsent(consentId, reason) {
      const rows = all("SELECT id, consent_ids FROM jobs WHERE status IN ('queued','running')").filter(r => pj(r.consent_ids, []).includes(consentId));
      return q._cancel(rows, reason);
    },
    cancelByForm: (formId, reason) => q._cancel(all("SELECT id FROM jobs WHERE form_id = ? AND status IN ('queued','running')", formId), reason)
  };
  return q;
}

module.exports = { createQueue, GPU_REQUIREMENTS, signConsentToken, meetsGpu };

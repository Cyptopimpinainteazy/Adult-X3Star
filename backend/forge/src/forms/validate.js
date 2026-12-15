'use strict';
/* Input validation for forms (same helper style as server/routes/common.js). */
const { HttpError, bad } = require('../errors');
const { screenPrompt } = require('../consent/promptPolicy');

const SLIDERS = ['bust', 'hips', 'glutes', 'waist', 'height', 'muscle'];
const SPECIES = ['human', 'alien', 'demon', 'elf', 'android', 'custom'];
const FEATURES = ['horns', 'tail', 'wings', 'glowing_eyes', 'pointed_ears', 'tentacles', 'fur', 'scales', 'halo', 'extra_eyes'];
const WORKFLOWS = ['x3star-realtime-morph@1', 'x3star-forge-preview@1'];

function str(v, name, min = 0, max = 200) {
  const s = typeof v === 'string' ? v.trim() : v == null ? '' : String(v).trim();
  if (s.length < min) throw bad(min > 0 && !s ? `${name} is required` : `${name} must be at least ${min} characters`);
  if (s.length > max) throw bad(`${name} must be at most ${max} characters`);
  return s;
}

/* multipart sends JSON fields as strings */
function parseJsonField(v, name) {
  if (v == null || v === '') return undefined;
  if (typeof v === 'object') return v;
  try { return JSON.parse(v); } catch { throw bad(`${name} must be JSON`); }
}

function morph(input) {
  const m = parseJsonField(input, 'morph') || {};
  const out = {};
  for (const k of SLIDERS) if (m[k] !== undefined) {
    const n = Number(m[k]); if (!Number.isFinite(n) || n < -1 || n > 1) throw bad(`morph.${k} must be between -1 and 1`); out[k] = n;
  }
  if (m.skinTone !== undefined) out.skinTone = str(m.skinTone, 'morph.skinTone', 1, 40);
  if (m.skinTexture !== undefined) out.skinTexture = str(m.skinTexture, 'morph.skinTexture', 1, 40);
  if (m.species !== undefined) { if (!SPECIES.includes(m.species)) throw bad(`morph.species must be one of: ${SPECIES.join(', ')}`); out.species = m.species; }
  if (m.extraLimbs !== undefined) { const n = Number(m.extraLimbs); if (!Number.isInteger(n) || n < 0 || n > 4) throw bad('morph.extraLimbs must be 0-4'); out.extraLimbs = n; }
  if (m.features !== undefined) {
    if (!Array.isArray(m.features) || m.features.some(f => !FEATURES.includes(f))) throw bad(`morph.features must be from: ${FEATURES.join(', ')}`);
    out.features = [...new Set(m.features)];
  }
  return out;
}

function pipeline(input) {
  const p = parseJsonField(input, 'pipeline') || {};
  const workflow = p.workflow || 'x3star-realtime-morph@1';
  if (!WORKFLOWS.includes(workflow)) throw bad(`pipeline.workflow must be one of: ${WORKFLOWS.join(', ')}`);
  const out = { workflow };
  if (p.instantIdWeight !== undefined) { const n = Number(p.instantIdWeight); if (!(n >= 0 && n <= 1.5)) throw bad('pipeline.instantIdWeight must be 0-1.5'); out.instantIdWeight = n; }
  if (p.controlnet !== undefined) out.controlnet = (Array.isArray(p.controlnet) ? p.controlnet : []).filter(c => ['openpose', 'depth', 'canny'].includes(c));
  if (p.seed !== undefined) out.seed = Number(p.seed) >>> 0;
  return out;
}

function prompt(v, name, required) {
  const s = str(v, name, required ? 3 : 0, 2000);
  const check = screenPrompt(s);
  if (!check.ok) throw new HttpError(422, check.code, check.message);
  return s || null;
}

module.exports = { str, morph, pipeline, prompt, SLIDERS, SPECIES, FEATURES, WORKFLOWS };

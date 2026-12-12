'use strict';
/* Growth routes: public email signup/unsubscribe API, the lead-magnet and unsubscribe pages, and the admin
   Growth endpoints (subscribers, content health, distribution log, repurposing kit). */
const express = require('express');
const A = require('../auth');
const G = require('../growth');
const { audit } = require('../db');
const { intIn, bad } = require('./common');
const { originFor } = require('./editorial');
const pages = require('../pages/growth');
const R = require('../referrals');

/* ---------- public API (mounted at /api) ---------- */
const api = express.Router();
api.post('/subscribe', A.rateLimit('subscribe', 10, 3600000), (req, res) => {
  const b = req.body || {};
  const list = typeof b.list === 'string' && Object.hasOwn(G.LISTS, b.list) ? b.list : null;
  // Honeypot: a filled hidden field is a bot. Answer like a success so it learns nothing, store nothing.
  if (typeof b.website === 'string' && b.website.trim()) return res.status(201).json({ ok: true, kit: list ? G.LISTS[list].kit : null, unsubscribe: null });
  const out = G.subscribe(req, b);
  res.status(201).json({ ok: true, kit: G.LISTS[out.list].kit, unsubscribe: out.token ? '/unsubscribe?t=' + out.token : null });
});
api.post('/unsubscribe', A.rateLimit('unsubscribe', 30, 3600000), (req, res) => {
  const out = G.unsubscribe((req.body || {}).token);
  res.json({ ok: true, list: out.list });
});

api.get('/referrals/me', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!req.user) return res.json({ signedIn: false });
  res.json({ signedIn: true, ...R.statsFor(req.user, originFor(req)) });
});

/* ---------- pages (mounted at /) ---------- */
const site = express.Router();
site.get(pages.KIT_PATH, (req, res) => {
  res.setHeader('Cache-Control', 'public, max-age=300');
  res.setHeader('X-Robots-Tag', 'noindex, follow');
  res.type('html').send(pages.renderKit({ origin: originFor(req) }));
});
site.get('/unsubscribe', (req, res) => {
  const row = G.byToken(req.query.t);
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.status(row ? 200 : 404).type('html').send(pages.renderUnsubscribe({ origin: originFor(req), row: row && { ...row, masked: G.maskEmail(row.email), token: req.query.t } }));
});

/* ---------- admin API (mounted at /api/admin/growth) ---------- */
const admin = express.Router();
admin.use((_req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });
admin.use(A.requireRole('admin'));
const opt = (v, list) => { if (v === undefined || v === '') return ''; if (typeof v !== 'string' || !list.includes(v)) throw bad('Invalid filter'); return v; };

admin.get('/subscribers', (req, res) => {
  const list = opt(req.query.list, Object.keys(G.LISTS)), status = opt(req.query.status, ['active', 'unsubscribed']);
  res.json({ ...G.subscriberStats(), rows: G.listSubscribers({ list, status, limit: 300 }) });
});
admin.get('/subscribers.csv', (req, res) => {
  const list = opt(req.query.list, Object.keys(G.LISTS));
  const { csv, count } = G.subscribersCsv({ list, origin: originFor(req) });
  audit(req.user.id, 'growth.subscribers_export', list || 'all', { count });
  res.setHeader('Content-Disposition', `attachment; filename="x3star-subscribers-${list || 'all'}-${new Date().toISOString().slice(0, 10)}.csv"`);
  res.type('text/csv; charset=utf-8').send(csv);
});
admin.delete('/subscribers/:id', (req, res) => {
  const row = G.deleteSubscriber(intIn(req.params.id, 'id', 1, Number.MAX_SAFE_INTEGER));
  audit(req.user.id, 'growth.subscriber_delete', row.id, { list: row.list, email: G.maskEmail(row.email) });
  res.json({ ok: true });
});

admin.get('/content', (req, res) => res.json(G.contentHealth({ days: intIn(req.query.days ?? 90, 'days', 7, 365) })));

admin.get('/distribution', (_req, res) => res.json(G.distribution()));
admin.post('/distribution', (req, res) => {
  const id = G.addPost(req.body || {}, req.user.id);
  audit(req.user.id, 'growth.distribution_add', id, { channel: req.body.channel, target: req.body.targetPath });
  res.status(201).json({ ok: true, id });
});
admin.put('/distribution/target', (req, res) => {
  const target = G.setWeeklyTarget((req.body || {}).target);
  audit(req.user.id, 'growth.weekly_target', 'distribution', { target });
  res.json({ ok: true, target });
});
admin.delete('/distribution/:id', (req, res) => {
  const row = G.deletePost(intIn(req.params.id, 'id', 1, Number.MAX_SAFE_INTEGER));
  audit(req.user.id, 'growth.distribution_delete', row.id, { channel: row.channel, target: row.target_path });
  res.json({ ok: true });
});

admin.get('/referrals', (req, res) => res.json(R.adminReport({ days: intIn(req.query.days ?? 30, 'days', 1, 365) })));

admin.get('/kit/:slug', (req, res) => res.json(G.repurpose(String(req.params.slug), originFor(req))));

module.exports = { api, site, admin };

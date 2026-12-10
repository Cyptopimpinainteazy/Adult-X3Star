'use strict';
/* Page-view counter: what is counted, what is skipped, the admin report and its access control. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'x3s-pv-'));
Object.assign(process.env, { DATA_DIR: dir, SEED_DEMO: '1', DEMO_TRAFFIC: '0', DEMO_PASSWORD: 'demo-pass-123', ADMIN_EMAIL: 'admin@test.local', ADMIN_PASSWORD: 'admin-pass-123', PAYMENTS_MODE: 'test' });
const { start } = require('../server/index.js');
const PV = require('../server/pageviews');
const D = require('../server/db');

const DESKTOP = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';
const PHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const GOOGLEBOT = 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)';

let server, base, adminCookie = '';
const settle = () => new Promise(r => setTimeout(r, 60));
const visit = (url, headers = {}, method = 'GET') => fetch(base + url, { method, headers: { 'user-agent': DESKTOP, ...headers }, redirect: 'manual' }).then(async r => { await r.arrayBuffer(); return r; });
async function admin(url) {
  const res = await fetch(base + url, { headers: { cookie: adminCookie } });
  return { status: res.status, data: await res.json() };
}

test.before(async () => {
  server = await start(0, '127.0.0.1');
  base = `http://127.0.0.1:${server.address().port}`;
  const res = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'admin@test.local', password: 'admin-pass-123' }) });
  assert.equal(res.status, 200);
  adminCookie = res.headers.get('set-cookie').split(';')[0];
});
test.after(async () => { await new Promise(r => server.close(r)); D.db.close(); fs.rmSync(dir, { recursive: true, force: true }); });

test('counts real page views and skips assets, API calls, dashboards, errors, bots and admins', async () => {
  assert.equal((await visit('/', { referer: 'https://www.google.com/search?q=x3star' })).status, 200);
  assert.equal((await visit('/jobs', { 'user-agent': PHONE, referer: base + '/' })).status, 200);
  assert.equal((await visit('/cam-model-guide?utm_campaign=denver&utm_source=ig')).status, 200);
  assert.equal((await visit('/', { 'user-agent': GOOGLEBOT })).status, 200);         // stored, flagged as a bot
  assert.equal((await visit('/', {}, 'HEAD')).status, 200);                           // not a page view
  assert.equal((await visit('/', { 'sec-purpose': 'prefetch' })).status, 200);       // speculative load
  assert.equal((await visit('/assets/admin.js')).status, 200);                        // static asset
  assert.equal((await visit('/api/health')).status, 200);                             // API
  assert.equal((await visit('/admin')).status, 200);                                  // internal dashboard
  assert.equal((await visit('/studio')).status, 200);
  assert.equal((await visit('/no-such-page-here')).status, 404);          // error
  assert.equal((await visit('/index.html')).status, 301);                 // redirect
  assert.equal((await visit('/', { cookie: adminCookie })).status, 200);            // signed-in admin
  await settle();

  const rows = D.all('SELECT path, referrer, campaign, source, device, bot FROM pageviews ORDER BY id');
  assert.deepEqual(rows.map(r => [r.path, r.bot]), [['/', 0], ['/jobs', 0], ['/cam-model-guide', 0], ['/', 1]]);
  assert.equal(rows[0].referrer, 'google.com');
  assert.equal(rows[1].referrer, 'self');
  assert.equal(rows[1].device, 'mobile');
  assert.equal(rows[2].campaign, 'denver');
  assert.equal(rows[2].source, 'ig');
  assert.ok(D.all('SELECT visitor FROM pageviews').every(r => /^[0-9a-f]{16}$/.test(r.visitor)), 'visitor is a hash, never a raw IP');
});

test('admin report: totals, series, pages, referrers, devices, campaigns', async () => {
  const { status, data } = await admin('/api/admin/pageviews?days=7');
  assert.equal(status, 200);
  assert.equal(data.days, 7);
  assert.equal(data.totals.views, 3);
  assert.equal(data.totals.bots, 1);
  assert.equal(data.totals.views24h, 3);
  assert.equal(data.totals.allTime, 3);
  assert.ok(data.totals.visitors >= 1 && data.totals.liveNow >= 1);
  assert.equal(data.series.views.length, 7);
  assert.equal(data.series.views.reduce((a, b) => a + b, 0), 3);
  assert.deepEqual(data.pages.map(p => p.path).sort(), ['/', '/cam-model-guide', '/jobs']);
  assert.ok(data.referrers.some(r => r.referrer === 'google.com'));
  assert.ok(!data.referrers.some(r => r.referrer === 'self'), 'in-site navigation is not a referrer');
  assert.ok(data.referrers.some(r => r.referrer === '(direct)'));
  assert.deepEqual(Object.fromEntries(data.devices.map(d => [d.device, d.views])), { desktop: 2, mobile: 1 });
  assert.deepEqual(data.campaigns, [{ campaign: 'denver', source: 'ig', views: 1 }]);
  assert.equal(data.recent.length, 3);
  assert.equal(data.recent[0].path, '/cam-model-guide');
});

test('admin report can be narrowed to one page', async () => {
  const { data } = await admin('/api/admin/pageviews?days=30&path=' + encodeURIComponent('/jobs'));
  assert.equal(data.page, '/jobs');
  assert.equal(data.totals.views, 1);
  assert.equal(data.totals.bots, 0);
  assert.deepEqual(data.pages.map(p => p.path), ['/jobs']);
  assert.ok(data.recent.every(v => v.path === '/jobs'));
});

test('admin report validates input and is admin-only', async () => {
  assert.equal((await admin('/api/admin/pageviews?days=0')).status, 400);
  assert.equal((await admin('/api/admin/pageviews?days=abc')).status, 400);
  assert.equal((await admin('/api/admin/pageviews?path=jobs')).status, 400);
  assert.equal((await fetch(base + '/api/admin/pageviews')).status, 401);
  const fan = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'fan@demo.x3star.local', password: 'demo-pass-123' }) });
  assert.equal(fan.status, 200);
  assert.equal((await fetch(base + '/api/admin/pageviews', { headers: { cookie: fan.headers.get('set-cookie').split(';')[0] } })).status, 403);
});

test('visitor hashes use a random per-install salt, not a public constant', () => {
  const row = D.get("SELECT value FROM settings WHERE key = 'pageview_salt'");
  assert.ok(row && /^[0-9a-f]{64}$/.test(row.value));
});

test('old rows are pruned past the retention window', () => {
  const old = Date.now() - 500 * 86400000;
  D.run("INSERT INTO pageviews (path, visitor, created_at) VALUES ('/old', 'abc', ?)", old);
  assert.equal(PV.prune(400), 1);
  assert.equal(D.get("SELECT COUNT(*) AS n FROM pageviews WHERE path = '/old'").n, 0);
});

test('device and bot detection', () => {
  assert.equal(PV.deviceOf(DESKTOP), 'desktop');
  assert.equal(PV.deviceOf(PHONE), 'mobile');
  assert.equal(PV.deviceOf('Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)'), 'tablet');
  assert.equal(PV.deviceOf('Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 Safari/537.36'), 'tablet');
  assert.equal(PV.deviceOf('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Mobile Safari/537.36'), 'mobile');
  assert.ok(PV.BOT_RE.test(GOOGLEBOT));
  assert.ok(PV.BOT_RE.test('curl/8.5.0'));
  assert.ok(!PV.BOT_RE.test(DESKTOP));
  assert.ok(!PV.BOT_RE.test(PHONE));
});

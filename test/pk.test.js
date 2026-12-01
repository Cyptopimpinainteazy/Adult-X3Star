'use strict';
/* PK final rush and winner rewards, end to end: short PK rounds on a throwaway server. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const WebSocket = require('ws');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'x3s-pk-'));
Object.assign(process.env, { DATA_DIR: dir, SEED_DEMO: '1', DEMO_TRAFFIC: '0', DEMO_PASSWORD: 'demo-pass-123', ADMIN_EMAIL: 'admin@test.local', ADMIN_PASSWORD: 'admin-pass-123', PAYMENTS_MODE: 'test' });
const D = require('../server/db');
// 4-second rounds that are all final rush, so every gift counts double
D.run("INSERT INTO settings (key, value, updated_at) VALUES ('economy', ?, ?)", JSON.stringify({ pk: { durationSec: 4, cooldownSec: 1, finalSec: 4 } }), Date.now());
const { start } = require('../server/index.js');

let server, base, jar = '';
async function call(method, url, body) {
  const headers = {}; if (jar) headers.cookie = jar;
  if (body !== undefined) headers['content-type'] = 'application/json';
  const res = await fetch(base + url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = res.headers.get('set-cookie'); if (set) jar = set.split(';')[0];
  let data = null; try { data = await res.json(); } catch {}
  return { status: res.status, data };
}
async function until(fn, ms = 12000) {
  const t0 = Date.now();
  for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) throw new Error('timed out'); await new Promise(r => setTimeout(r, 120)); }
}

test.before(async () => { server = await start(0, '127.0.0.1'); base = `http://127.0.0.1:${server.address().port}`; });
test.after(async () => { await new Promise(r => server.close(r)); D.db.close(); fs.rmSync(dir, { recursive: true, force: true }); });

test('the final rush counts gifts double; the winning MVP gets bonus XP, a timed badge and a reward notice', async () => {
  assert.equal((await call('POST', '/api/auth/register', { email: 'pk@fan.test', name: 'pkfan', password: 'password123', adult: true })).status, 201);
  const ws = await new Promise((resolve, reject) => { const w = new WebSocket(base.replace('http', 'ws') + '/ws', { headers: { cookie: jar } }); w.on('open', () => resolve(w)); w.on('error', reject); });
  const msgs = []; ws.on('message', (raw) => { try { msgs.push(JSON.parse(raw)); } catch {} });
  const live = await until(async () => { const p = (await call('GET', '/api/pk')).data.pk; return p.phase === 'live' && p.endsAt - Date.now() > 1500 ? p : null; });
  assert.deepEqual(live.final, { sec: 4, multiplier: 2 });
  assert.equal(live.a.streak, 0);
  const g = await call('POST', '/api/econ/gift', { creatorId: live.a.id, giftId: 'heart', qty: 1 });
  assert.equal(g.status, 200);
  assert.equal(g.data.result.pkSide, 'a'); assert.equal(g.data.result.pkMultiplier, 2); assert.equal(g.data.result.pkPoints, 20);
  assert.equal(g.data.econ.missions.daily.find(m => m.id === 'pk1').done, true, 'gifting during a live PK completes the PK mission');
  const reward = await until(() => msgs.find(m => m.type === 'reward' && m.kind === 'pk' && m.pk === live.id));
  assert.equal(reward.mvp, true); assert.equal(reward.badge, 'bdg_mvp'); assert.equal(reward.xp, 2, '10% of 20 points');
  const row = D.get('SELECT * FROM pk_results WHERE id = ?', live.id);
  assert.equal(row.winner_id, live.a.id); assert.equal(row.a_score, 20); assert.equal(row.b_score, 0);
  assert.equal(row.mvp_name, 'pkfan'); assert.ok(row.mvp_user_id);
  const ended = msgs.find(m => m.type === 'pk' && m.state.id === live.id && m.state.phase === 'result');
  assert.equal(ended.state.winner, 'a'); assert.equal(ended.state.a.streak, 1);
  assert.deepEqual(ended.state.reward, { name: 'pkfan', badge: true, hours: 24 });
  const econ = (await call('GET', '/api/econ')).data.econ;
  assert.ok(econ.inventory.bdg_mvp && econ.inventory.bdg_mvp.exp > Date.now() + 23 * 3600000, 'a 24 h badge');
  ws.close();
});

test('a draw rewards nobody and resets both streaks', async () => {
  const live = await until(async () => { const p = (await call('GET', '/api/pk')).data.pk; return p.phase === 'live' ? p : null; });
  const ended = await until(async () => { const p = (await call('GET', '/api/pk')).data.pk; return p.id === live.id && p.phase === 'result' ? p : null; });
  assert.equal(ended.winner, 'draw'); assert.equal(ended.reward, null);
  assert.equal(ended.a.streak, 0); assert.equal(ended.b.streak, 0);
  assert.equal(D.get('SELECT winner_id FROM pk_results WHERE id = ?', live.id).winner_id, null);
});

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
  try {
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
  } finally { ws.terminate(); }
});

test('a draw rewards nobody and resets both streaks', async () => {
  const live = await until(async () => { const p = (await call('GET', '/api/pk')).data.pk; return p.phase === 'live' ? p : null; });
  const ended = await until(async () => { const p = (await call('GET', '/api/pk')).data.pk; return p.id === live.id && p.phase === 'result' ? p : null; });
  assert.equal(ended.winner, 'draw'); assert.equal(ended.reward, null);
  assert.equal(ended.a.streak, 0); assert.equal(ended.b.streak, 0);
  assert.equal(D.get('SELECT winner_id FROM pk_results WHERE id = ?', live.id).winner_id, null);
});

/* ---------- review fixes ---------- */
async function req(cookie, method, url, body) {
  const headers = {}; if (cookie) headers.cookie = cookie;
  if (body !== undefined) headers['content-type'] = 'application/json';
  const res = await fetch(base + url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = res.headers.get('set-cookie');
  let data = null; try { data = await res.json(); } catch {}
  return { status: res.status, data, cookie: set ? set.split(';')[0] : cookie };
}
const openWs = (cookie) => new Promise((resolve, reject) => { const w = new WebSocket(base.replace('http', 'ws') + '/ws', { headers: { cookie } }); const msgs = []; w.on('message', (raw) => { try { msgs.push(JSON.parse(raw)); } catch {} }); w.on('open', () => resolve({ w, msgs })); w.on('error', reject); });
const liveRound = () => until(async () => { const p = (await req('', 'GET', '/api/pk')).data.pk; return p.phase === 'live' && p.endsAt - Date.now() > 1800 ? p : null; });

test('a fan who backed both creators is rewarded for the winning side\'s points only', async () => {
  const me = await req('', 'POST', '/api/auth/register', { email: 'both@fan.test', name: 'bothfan', password: 'password123', adult: true });
  assert.equal(me.status, 201);
  const { w, msgs } = await openWs(me.cookie);
  try {   // a failed assertion must not leave the socket open: the server could not shut down
    const live = await liveRound();
    assert.equal((await req(me.cookie, 'POST', '/api/econ/gift', { creatorId: live.b.id, giftId: 'rose', qty: 1 })).data.result.pkPoints, 2, 'the loser first');
    assert.equal((await req(me.cookie, 'POST', '/api/econ/gift', { creatorId: live.a.id, giftId: 'heart', qty: 1 })).data.result.pkPoints, 20, 'then the winner');
    const reward = await until(() => msgs.find(m => m.type === 'reward' && m.pk === live.id));
    assert.equal(reward.mvp, true); assert.equal(reward.xp, 2, '10% of the 20 winning-side points, not of all 22');
    const row = D.get('SELECT * FROM pk_results WHERE id = ?', live.id);
    assert.equal(row.a_score, 20); assert.equal(row.b_score, 2); assert.equal(row.mvp_name, 'bothfan');
  } finally { w.terminate(); }
});

test('reward notices skip a socket whose session was revoked', async () => {
  const a = await req('', 'POST', '/api/auth/register', { email: 'rev@fan.test', name: 'revfan', password: 'password123', adult: true });
  const b = await req('', 'POST', '/api/auth/login', { email: 'rev@fan.test', password: 'password123' });
  assert.ok(a.cookie && b.cookie && a.cookie !== b.cookie, 'two sessions');
  const sa = await openWs(a.cookie), sb = await openWs(b.cookie);
  try {
    assert.equal((await req(a.cookie, 'POST', '/api/auth/logout')).status, 200, 'session A revoked; its socket stays open');
    const live = await liveRound();
    assert.equal((await req(b.cookie, 'POST', '/api/econ/gift', { creatorId: live.a.id, giftId: 'heart', qty: 1 })).status, 200);
    await until(() => sb.msgs.find(m => m.type === 'reward' && m.pk === live.id));
    await new Promise(r => setTimeout(r, 300));
    assert.equal(sa.msgs.filter(m => m.type === 'reward').length, 0, 'nothing private reaches the revoked socket');
  } finally { sa.w.terminate(); sb.w.terminate(); }
});

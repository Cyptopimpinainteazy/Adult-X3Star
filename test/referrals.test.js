'use strict';
/* Share rewards: fans earn diamonds for real visits, sign-ups and first purchases through their link; creators earn
   beans only for referred first purchases. Covers dedupe, crawlers, self-referral, daily caps, test orders,
   purchase window, config validation and access control. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const ADMIN_PASS = crypto.randomBytes(18).toString('base64url');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'x3s-ref-'));
Object.assign(process.env, { DATA_DIR: dir, DB_FILE: path.join(dir, 'ref.db'), SITE_URL: 'https://www.x3star.example', SEED_DEMO: '0', DEMO_TRAFFIC: '0', PAYMENTS_MODE: 'test', TRUST_PROXY: '1', ADMIN_EMAIL: 'ref-admin@test.local', ADMIN_PASSWORD: ADMIN_PASS, COOKIE_SECURE: '0' });
const { start } = require('../server/index.js');
const D = require('../server/db');
const S = require('../server/services');
const R = require('../server/referrals');
const { fulfilOrder } = require('../server/routes/econ');

const DAY = 86400000;
let server, base, adminCookie;
const ua = (n) => `Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/130.0 Safari/537.36 visitor-${n}`;
// Behind the production proxy each person has their own address; the tests do the same (TRUST_PROXY + X-Forwarded-For).
const req = (url, { method = 'GET', body, cookie = '', agent = ua('default'), ip = '198.51.100.1' } = {}) => fetch(base + url, { method, redirect: 'manual', headers: { 'user-agent': agent, 'x-forwarded-for': ip, cookie, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
const settle = () => new Promise(r => setTimeout(r, 40));      // visit rewards are written on 'finish'
const diamondsOf = (id) => S.loadEcon(D.get('SELECT * FROM users WHERE id = ?', id)).diamonds;
const rows = (id, kind) => D.all('SELECT * FROM referral_rewards WHERE referrer_id = ? AND kind = ? ORDER BY id', id, kind);
let n = 0;
async function register(extra = {}, agent = ua('reg-' + (++n)), ip = `203.0.113.${(n % 250) + 1}`) {
  const name = 'refuser' + (++n);
  const res = await req('/api/auth/register', { method: 'POST', agent, ip, body: { email: name + '@test.local', name, password: 'pass-' + crypto.randomBytes(8).toString('hex'), adult: true, ...extra } });
  assert.equal(res.status, 201);
  const user = D.get('SELECT * FROM users WHERE name = ?', name);
  return { user, cookie: res.headers.get('set-cookie').split(';')[0] };
}
function creatorAccount() {
  const name = 'refcreator' + (++n), now = Date.now();
  const id = Number(D.run("INSERT INTO users (email, name, pass_hash, role, econ, ref_code, created_at) VALUES (?,?,?,?,?,?,?)", name + '@test.local', name, 'x', 'creator', JSON.stringify(S.E.newState(S.econConfig(), now)), S.refCode(), now).lastInsertRowid);
  D.run("INSERT INTO creators (id, user_id, name, ticker, niche, created_at) VALUES (?,?,?,?,?,?)", name, id, name, 'RC' + n, 'test', now);
  return D.get('SELECT * FROM users WHERE id = ?', id);
}
function paidOrder(userId, packId = 'd980', { test: isTest = 0 } = {}) {
  const pack = S.econConfig().diamondPacks.find(p => p.id === packId);
  const id = 'ord_' + crypto.randomBytes(6).toString('hex');
  D.run("INSERT INTO orders (id, user_id, pack_id, usd, provider, status, test, created_at) VALUES (?,?,?,?,?,?,?,?)", id, userId, packId, pack.usd, isTest ? 'test' : 'provider', 'pending', isTest, Date.now());
  fulfilOrder(id, 'ext_' + id);
  return id;
}

test.before(async () => {
  server = await start(0, '127.0.0.1');
  base = `http://127.0.0.1:${server.address().port}`;
  const res = await req('/api/auth/login', { method: 'POST', body: { email: 'ref-admin@test.local', password: ADMIN_PASS } });
  adminCookie = res.headers.get('set-cookie').split(';')[0];
});
test.after(async () => { await new Promise(r => server.close(r)); D.db.close(); fs.rmSync(dir, { recursive: true, force: true }); });

test('visits pay once per new visitor; crawlers, errors, bad codes and the referrer themself do not', async () => {
  const { user: fan, cookie } = await register();
  const before = diamondsOf(fan.id);
  await req('/blog?ref=' + fan.ref_code, { agent: ua('v1') });
  await req('/blog/topics/creators?ref=' + fan.ref_code.toLowerCase(), { agent: ua('v2') });    // codes are case-insensitive
  await req('/casting?ref=' + fan.ref_code, { agent: ua('v1') });                               // same visitor again
  await req('/blog?ref=' + fan.ref_code, { agent: 'Googlebot/2.1 (+http://www.google.com/bot.html)' });
  await req('/blog/no-such-article?ref=' + fan.ref_code, { agent: ua('v404') });               // 404 page
  await req('/api/me?ref=' + fan.ref_code, { agent: ua('vapi') });                              // not a page view
  await req('/blog?ref=ZZZZZZZZ', { agent: ua('v3') });                                         // unknown code
  await req('/blog?ref=' + fan.ref_code, { agent: ua('v5'), cookie });                          // referrer signed in
  await settle();
  const visits = rows(fan.id, 'visit');
  assert.equal(visits.length, 2);
  assert.ok(visits.every(v => v.status === 'paid' && v.diamonds === 2));
  assert.equal(diamondsOf(fan.id), before + 4);
  assert.ok(D.get("SELECT 1 FROM econ_log WHERE user_id = ? AND action = 'referral_visit'", fan.id));
});

test('a device the referrer has used while signed in never earns them a reward', async () => {
  const { user: fan, cookie } = await register();
  await req('/blog', { agent: ua('own-device'), cookie });            // the referrer browses signed in
  await settle();
  await req('/blog?ref=' + fan.ref_code, { agent: ua('own-device') }); // later, signed out, same device
  await settle();
  assert.deepEqual(rows(fan.id, 'visit').map(v => v.status), ['blocked_self']);
  const { user: alt } = await register({ ref: fan.ref_code }, ua('own-device'), '198.51.100.1');
  assert.equal(rows(fan.id, 'signup')[0].status, 'blocked_self');
  assert.equal(rows(fan.id, 'signup')[0].referred_user_id, alt.id);
  paidOrder(alt.id);
  assert.equal(rows(fan.id, 'purchase')[0].status, 'blocked_self', 'a self-referred account never pays on purchase either');
});

test('daily caps: rewarded visits and sign-ups stop at the cap and are recorded as capped', async () => {
  const { user: fan } = await register();
  const cap = S.econConfig().referrals.visitDailyCap;
  for (let i = 0; i < cap + 3; i++) await req('/blog?ref=' + fan.ref_code, { agent: ua('cap-' + i) });
  await settle();
  const visits = rows(fan.id, 'visit');
  assert.equal(visits.filter(v => v.status === 'paid').length, cap);
  assert.equal(visits.filter(v => v.status === 'capped').length, 3);
  assert.ok(visits.filter(v => v.status === 'capped').every(v => v.diamonds === 0));

  const signupCap = S.econConfig().referrals.signupDailyCap, before = diamondsOf(fan.id);
  for (let i = 0; i < signupCap + 1; i++) await register({ ref: fan.ref_code });
  const signups = rows(fan.id, 'signup');
  assert.equal(signups.filter(s => s.status === 'paid').length, signupCap);
  assert.equal(signups.filter(s => s.status === 'capped').length, 1);
  assert.equal(diamondsOf(fan.id), before + signupCap * S.econConfig().referrals.signupDiamonds);
});

test('first real purchase: fan referrer gets a share of the pack’s diamonds, once; test orders never pay', async () => {
  const { user: fan } = await register();
  const { user: friend } = await register({ ref: fan.ref_code });
  const afterSignup = diamondsOf(fan.id);
  paidOrder(friend.id, 'd980', { test: 1 });
  assert.equal(rows(fan.id, 'purchase').length, 0, 'test-mode orders are ignored');
  const order = paidOrder(friend.id, 'd980');
  const [p] = rows(fan.id, 'purchase');
  assert.equal(p.status, 'paid');
  assert.equal(p.order_id, order);
  assert.equal(p.diamonds, 98, '10% of the 980 base diamonds; pack bonuses excluded');
  assert.equal(diamondsOf(fan.id), afterSignup + 98);
  paidOrder(friend.id, 'd6480');
  assert.equal(rows(fan.id, 'purchase').length, 1, 'only the first purchase pays');
  assert.equal(D.get("SELECT status FROM orders WHERE id = ?", order).status, 'paid');
});

test('creator referrers earn beans, only for purchases, capped; visits and sign-ups are tracked but unpaid', async () => {
  const creator = creatorAccount();
  const wallet = () => D.get('SELECT beans, beans_total FROM creators WHERE user_id = ?', creator.id);
  const diamonds = diamondsOf(creator.id);
  await req('/blog?ref=' + creator.ref_code, { agent: ua('cv1') });
  await settle();
  const { user: fan } = await register({ ref: creator.ref_code });
  assert.equal(rows(creator.id, 'visit')[0].status, 'tracked');
  assert.equal(rows(creator.id, 'signup')[0].status, 'tracked');
  assert.equal(diamondsOf(creator.id), diamonds, 'creators get no diamonds for sharing');
  paidOrder(fan.id, 'd6480');                                    // $99.99 → 10% = $9.999 → 1249 beans at $0.008
  const [p] = rows(creator.id, 'purchase');
  assert.equal(p.status, 'paid');
  assert.equal(p.beans, 1249);
  assert.equal(p.diamonds, 0);
  assert.deepEqual({ ...wallet() }, { beans: 1249, beans_total: 1249 });

  const big = creatorAccount();
  const { user: whale } = await register({ ref: big.ref_code });
  S.setEconOverrides({ ...S.econOverrides(), referrals: { creatorPurchasePct: 50 } });
  try { paidOrder(whale.id, 'd6480'); } finally { S.setEconOverrides({ ...S.econOverrides(), referrals: {} }); }
  assert.equal(rows(big.id, 'purchase')[0].beans, 1250, 'capped at creatorPurchaseMaxBeans');
});

test('no reward after the purchase window, when disabled, or for agents', async () => {
  const { user: fan } = await register();
  const { user: late } = await register({ ref: fan.ref_code });
  D.run('UPDATE users SET created_at = ? WHERE id = ?', Date.now() - 31 * DAY, late.id);
  paidOrder(late.id);
  assert.equal(rows(fan.id, 'purchase').length, 0);

  S.setEconOverrides({ ...S.econOverrides(), referrals: { enabled: false } });
  try {
    await req('/blog?ref=' + fan.ref_code, { agent: ua('off-1') });
    await settle();
    assert.equal(rows(fan.id, 'visit').at(-1).status, 'tracked');
  } finally { S.setEconOverrides({ ...S.econOverrides(), referrals: {} }); }

  const { user: agent } = await register();
  D.run("UPDATE users SET role = 'agent' WHERE id = ?", agent.id);
  const { user: recruit } = await register({ ref: agent.ref_code });
  paidOrder(recruit.id);
  assert.deepEqual(rows(agent.id, 'signup').map(r => r.status), ['tracked']);
  assert.deepEqual(rows(agent.id, 'purchase').map(r => r.status), ['tracked']);
});

test('referral config is validated like the rest of the economy', () => {
  for (const bad of [{ visitDiamonds: -1 }, { enabled: 'yes' }, { fanPurchasePct: 150 }, { signupDailyCap: 'many' }]) {
    assert.throws(() => S.setEconOverrides({ ...S.econOverrides(), referrals: bad }), /referral/, JSON.stringify(bad));
  }
});

test('/api/referrals/me reports real counts; admin report is admin-only', async () => {
  let res = await req('/api/referrals/me');
  assert.deepEqual(await res.json(), { signedIn: false });
  const { user: fan, cookie } = await register();
  await req('/blog?ref=' + fan.ref_code, { agent: ua('me-1') });
  await settle();
  res = await req('/api/referrals/me', { cookie });
  const me = await res.json();
  assert.equal(me.code, fan.ref_code);
  assert.equal(me.link, 'https://www.x3star.example/?ref=' + fan.ref_code);
  assert.equal(me.rules.currency, 'diamonds');
  assert.equal(me.visits, 1);
  assert.equal(me.earned.diamonds, 2);
  assert.equal(me.today.visitsPaid, 1);

  assert.equal((await req('/api/admin/growth/referrals')).status, 401);
  assert.equal((await req('/api/admin/growth/referrals', { cookie })).status, 403);
  res = await req('/api/admin/growth/referrals', { cookie: adminCookie });
  assert.equal(res.status, 200);
  const report = await res.json();
  assert.ok(report.top.length > 0);
  assert.ok(report.totals.some(t => t.status === 'blocked_self'));
  assert.equal(typeof report.beanUsd, 'number');
});

test('purchase reward math: no float drift, zero bean rate pays nothing, fractional settings rejected', () => {
  const cfg = S.econConfig();
  assert.equal(S.E.referralPurchaseReward(cfg, 'creator', 2.32, 0).beans, 29, '$2.32 × 10% ÷ $0.008 = 29 beans exactly');
  assert.equal(S.E.referralPurchaseReward({ ...cfg, beanUsd: 0 }, 'creator', 99.99, 0).beans, 0);
  assert.equal(S.E.referralPurchaseReward(cfg, 'fan', 0.99, 60).diamonds, 6);
  for (const bad of [{ visitDiamonds: 2.5 }, { visitDailyCap: 2.5 }, { purchaseWindowDays: 0.5 }, { creatorPurchaseMaxBeans: 10.1 }]) {
    assert.throws(() => S.setEconOverrides({ ...S.econOverrides(), referrals: bad }), /whole number/, JSON.stringify(bad));
  }
  S.setEconOverrides({ ...S.econOverrides(), referrals: { fanPurchasePct: 12.5 } });    // percentages may be fractional
  S.setEconOverrides({ ...S.econOverrides(), referrals: {} });
});

test('a failed credit inside order fulfilment leaves no paid row behind, so the reward can still be paid', async () => {
  const { user: fan } = await register();
  const { user: buyer } = await register({ ref: fan.ref_code });
  const order = 'ord_' + crypto.randomBytes(6).toString('hex');
  D.run("INSERT INTO orders (id, user_id, pack_id, usd, provider, status, test, created_at) VALUES (?,?,?,?,?,?,?,?)", order, buyer.id, 'd980', 14.99, 'provider', 'paid', 0, Date.now());
  const real = S.withEcon;
  S.withEcon = () => { throw new Error('simulated credit failure'); };
  try {
    D.tx(() => { assert.throws(() => R.recordPurchase(D.get('SELECT * FROM orders WHERE id = ?', order)), /simulated/); });
  } finally { S.withEcon = real; }
  assert.equal(rows(fan.id, 'purchase').length, 0, 'the ledger row was rolled back with the failed credit');
  const before = diamondsOf(fan.id);
  assert.equal(R.recordPurchase(D.get('SELECT * FROM orders WHERE id = ?', order)), 'paid');
  assert.equal(diamondsOf(fan.id), before + 98);
});

test('paused rewards are reported as paused, not as an ineligible role', () => {
  S.setEconOverrides({ ...S.econOverrides(), referrals: { enabled: false } });
  try {
    assert.deepEqual(R.rulesFor('fan'), { enabled: false, role: 'fan', reason: 'paused' });
    assert.deepEqual(R.rulesFor('creator'), { enabled: false, role: 'creator', reason: 'paused' });
  } finally { S.setEconOverrides({ ...S.econOverrides(), referrals: {} }); }
  assert.deepEqual(R.rulesFor('agent'), { enabled: false, role: 'agent', reason: 'role' });
});

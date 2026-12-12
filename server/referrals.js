'use strict';
/* Share rewards.
 *
 * Tapping "share" can't be verified, so nothing is paid for the tap. Rewards are paid when someone really arrives
 * through a referrer's link (?ref=CODE):
 *   visit     a new visitor lands on a page            fan referrer → diamonds (once per visitor, daily cap)
 *   signup    that visitor creates an account          fan referrer → diamonds (once per account, daily cap)
 *   purchase  the referred account's first real buy   fan → % of the pack's diamonds; creator → % of the USD as beans
 * Creators are only paid in beans, and only for real purchases, because beans cash out.
 * Agents and admins are tracked but never paid (agents already earn agency commission).
 *
 * Every outcome is written to referral_rewards: paid, capped, blocked_self, tracked, or no_wallet. Unique indexes
 * make each visitor / account / first purchase count once per referrer, however often a request is retried. */
const { db, all, get, run, tx } = require('./db');
const S = require('./services');
const PV = require('./pageviews');

const DAY = 86400000;
const CODE_RE = /^[A-Z0-9]{4,16}$/;
const SELF_LOOKBACK_DAYS = 180;

db.exec(`
CREATE TABLE IF NOT EXISTS referral_rewards (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  referrer_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind             TEXT NOT NULL CHECK (kind IN ('visit','signup','purchase')),
  status           TEXT NOT NULL CHECK (status IN ('paid','capped','blocked_self','tracked','no_wallet')),
  visitor          TEXT NOT NULL DEFAULT '',
  referred_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  order_id         TEXT,
  path             TEXT NOT NULL DEFAULT '',
  diamonds         INTEGER NOT NULL DEFAULT 0,
  beans            INTEGER NOT NULL DEFAULT 0,
  day              INTEGER NOT NULL,
  created_at       INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS referral_visit_once  ON referral_rewards(referrer_id, visitor) WHERE kind = 'visit';
CREATE UNIQUE INDEX IF NOT EXISTS referral_signup_once ON referral_rewards(referred_user_id) WHERE kind = 'signup';
CREATE UNIQUE INDEX IF NOT EXISTS referral_buy_once    ON referral_rewards(referred_user_id) WHERE kind = 'purchase';
CREATE INDEX IF NOT EXISTS referral_rewards_by_referrer ON referral_rewards(referrer_id, kind, day);
CREATE INDEX IF NOT EXISTS referral_rewards_time ON referral_rewards(created_at DESC);
CREATE INDEX IF NOT EXISTS pageviews_user_visitor ON pageviews(user_id, visitor, created_at);
`);

const dayOf = (now, cfg) => Math.floor((now + (cfg.dayOffsetMinutes || 0) * 60000) / DAY);
const normCode = v => (typeof v === 'string' ? v.trim().toUpperCase().slice(0, 16) : '');
function referrerByCode(code) {
  const c = normCode(code);
  return CODE_RE.test(c) ? get('SELECT id, role, banned FROM users WHERE ref_code = ?', c) || null : null;
}
/** Does this device/network belong to the referrer? True if they were ever seen logged in with this visitor hash. */
function sameDevice(referrerId, visitor, now) {
  return !!(visitor && get('SELECT 1 FROM pageviews WHERE user_id = ? AND visitor = ? AND created_at > ? LIMIT 1', referrerId, visitor, now - SELF_LOOKBACK_DAYS * DAY));
}
/* A savepoint around "write ledger row + credit": if crediting throws, the row is rolled back with it, even when this
   runs inside order fulfilment's transaction (which catches reward errors so the purchase stands). Without it a
   'paid' row could commit with nothing credited, and the unique index would block the reward for good. */
let sp = 0;
function atomic(fn) {
  const name = 'referral_' + (++sp);
  db.exec(`SAVEPOINT ${name}`);
  try { const out = fn(); db.exec(`RELEASE ${name}`); return out; }
  catch (e) { try { db.exec(`ROLLBACK TO ${name}`); db.exec(`RELEASE ${name}`); } catch { /* outer rollback handles it */ } throw e; }
}
const paidToday = (referrerId, kind, day) => get("SELECT COUNT(*) AS n FROM referral_rewards WHERE referrer_id = ? AND kind = ? AND day = ? AND status = 'paid'", referrerId, kind, day).n;

function creditDiamonds(userId, kind, diamonds, data) {
  S.withEcon(userId, 'referral_' + kind, (s) => { s.diamonds += diamonds; return { kind, diamonds, ...data }; });
}
function creditBeans(creatorId, beans) {
  run('UPDATE creators SET beans = beans + ?, beans_total = beans_total + ? WHERE id = ?', beans, beans, creatorId);
}
function insert(row) {
  return run(`INSERT OR IGNORE INTO referral_rewards (referrer_id, kind, status, visitor, referred_user_id, order_id, path, diamonds, beans, day, created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)`, row.referrer_id, row.kind, row.status, row.visitor || '', row.referred_user_id ?? null, row.order_id ?? null, row.path || '', row.diamonds || 0, row.beans || 0, row.day, row.created_at);
}

/** A fan earns per-visit / per-signup diamonds; everyone else is only tracked. */
function fanReward(ref, kind, visitor, now, cfg, extra) {
  const r = cfg.referrals, day = dayOf(now, cfg);
  const row = { referrer_id: ref.id, kind, visitor, day, created_at: now, ...extra };
  if (kind === 'visit' && get("SELECT 1 FROM referral_rewards WHERE kind = 'visit' AND referrer_id = ? AND visitor = ?", ref.id, visitor)) return 'duplicate';
  if (sameDevice(ref.id, visitor, now)) return insert({ ...row, status: 'blocked_self' }).changes ? 'blocked_self' : 'duplicate';
  if (ref.role !== 'fan' || !r.enabled) return insert({ ...row, status: 'tracked' }).changes ? 'tracked' : 'duplicate';
  const amount = kind === 'visit' ? r.visitDiamonds : r.signupDiamonds, cap = kind === 'visit' ? r.visitDailyCap : r.signupDailyCap;
  if (!amount || paidToday(ref.id, kind, day) >= cap) return insert({ ...row, status: 'capped' }).changes ? 'capped' : 'duplicate';
  return atomic(() => {
    if (!insert({ ...row, status: 'paid', diamonds: amount }).changes) return 'duplicate';
    creditDiamonds(ref.id, kind, amount, { visitor: kind === 'visit' ? visitor : undefined, referred: extra.referred_user_id });
    return 'paid';
  });
}

/** Visit: called after a countable HTML page view that carried ?ref=CODE. */
function recordVisit(req, now = Date.now()) {
  const ref = referrerByCode(req.query && req.query.ref);
  if (!ref || ref.banned) return null;
  if (req.user && req.user.id === ref.id) return 'self';
  const cfg = S.econConfig();
  return tx(() => fanReward(ref, 'visit', PV.visitorHash(req), now, cfg, { path: String(req.path).slice(0, 200) }));
}

/** Express middleware: mount after the page-view counter. Pays only for 2xx HTML views from browsers. */
function middleware(req, res, next) {
  if (req.query && typeof req.query.ref === 'string' && PV.countable(req)) {
    res.on('finish', () => {
      const ua = String(req.headers['user-agent'] || '');
      const html = String(res.getHeader('content-type') || '').startsWith('text/html');
      if (res.statusCode < 200 || res.statusCode >= 300 || !html || !ua || PV.BOT_RE.test(ua)) return;
      try { recordVisit(req); } catch (e) { console.error('referrals: visit not recorded', e.message); }
    });
  }
  next();
}

/** Signup: called inside registration once the new user row exists with referred_by set. */
function recordSignup(req, newUserId, referrerId, now = Date.now()) {
  const ref = get('SELECT id, role, banned FROM users WHERE id = ?', referrerId);
  if (!ref || ref.banned || ref.id === newUserId) return null;
  return tx(() => fanReward(ref, 'signup', PV.visitorHash(req), now, S.econConfig(), { referred_user_id: newUserId }));
}

/** First purchase: called from order fulfilment. Test-mode orders never pay (beans are real money). */
function recordPurchase(order, now = Date.now()) {
  if (!order || order.test) return null;
  const buyer = get('SELECT id, referred_by, created_at FROM users WHERE id = ?', order.user_id);
  if (!buyer || !buyer.referred_by) return null;
  const cfg = S.econConfig(), r = cfg.referrals;
  if (now - buyer.created_at > r.purchaseWindowDays * DAY) return null;
  const earlier = get("SELECT COUNT(*) AS n FROM orders WHERE user_id = ? AND status = 'paid' AND test = 0 AND id <> ?", buyer.id, order.id).n;
  if (earlier) return null;
  const ref = get('SELECT id, role, banned FROM users WHERE id = ?', buyer.referred_by);
  if (!ref || ref.banned) return null;
  const pack = (cfg.diamondPacks || []).find(p => p.id === order.pack_id);
  const row = { referrer_id: ref.id, kind: 'purchase', referred_user_id: buyer.id, order_id: order.id, day: dayOf(now, cfg), created_at: now };
  return tx(() => {
    const signup = get("SELECT status FROM referral_rewards WHERE kind = 'signup' AND referred_user_id = ?", buyer.id);
    if (signup && signup.status === 'blocked_self') return insert({ ...row, status: 'blocked_self' }).changes ? 'blocked_self' : 'duplicate';
    if (!r.enabled || !['fan', 'creator'].includes(ref.role)) return insert({ ...row, status: 'tracked' }).changes ? 'tracked' : 'duplicate';
    const reward = S.E.referralPurchaseReward(cfg, ref.role, order.usd, pack ? pack.diamonds : 0);
    if (ref.role === 'creator') {
      const creator = get('SELECT id FROM creators WHERE user_id = ?', ref.id);
      if (!creator) return insert({ ...row, status: 'no_wallet' }).changes ? 'no_wallet' : 'duplicate';
      return atomic(() => {
        if (!insert({ ...row, status: 'paid', beans: reward.beans }).changes) return 'duplicate';
        if (reward.beans) creditBeans(creator.id, reward.beans);
        return 'paid';
      });
    }
    return atomic(() => {
      if (!insert({ ...row, status: 'paid', diamonds: reward.diamonds }).changes) return 'duplicate';
      if (reward.diamonds) creditDiamonds(ref.id, 'purchase', reward.diamonds, { referred: buyer.id });
      return 'paid';
    });
  });
}

/* ---------- reporting ---------- */
function rulesFor(role, cfg = S.econConfig()) {
  const r = cfg.referrals;
  if (!['fan', 'creator'].includes(role)) return { enabled: false, role, reason: 'role' };
  if (!r.enabled) return { enabled: false, role, reason: 'paused' };
  if (role === 'creator') return { enabled: true, role, currency: 'beans', purchasePct: r.creatorPurchasePct, purchaseMaxBeans: r.creatorPurchaseMaxBeans, purchaseWindowDays: r.purchaseWindowDays, beanUsd: cfg.beanUsd };
  if (role === 'fan') return { enabled: true, role, currency: 'diamonds', visitDiamonds: r.visitDiamonds, visitDailyCap: r.visitDailyCap, signupDiamonds: r.signupDiamonds, signupDailyCap: r.signupDailyCap, purchasePct: r.fanPurchasePct, purchaseMaxDiamonds: r.fanPurchaseMaxDiamonds, purchaseWindowDays: r.purchaseWindowDays };
  return { enabled: false, role, reason: 'role' };
}
function statsFor(user, origin, now = Date.now()) {
  const cfg = S.econConfig(), day = dayOf(now, cfg);
  const rows = all("SELECT kind, status, COUNT(*) AS n, SUM(diamonds) AS d, SUM(beans) AS b FROM referral_rewards WHERE referrer_id = ? GROUP BY kind, status", user.id);
  const count = (kind, status) => rows.filter(x => x.kind === kind && (!status || x.status === status)).reduce((a, x) => a + x.n, 0);
  return {
    code: user.ref_code,
    link: origin + '/?ref=' + user.ref_code,
    rules: rulesFor(user.role, cfg),
    visits: count('visit'), signups: count('signup'), purchases: count('purchase'),
    earned: { diamonds: rows.reduce((a, x) => a + (x.d || 0), 0), beans: rows.reduce((a, x) => a + (x.b || 0), 0) },
    today: { visitsPaid: paidToday(user.id, 'visit', day), signupsPaid: paidToday(user.id, 'signup', day) },
    recent: all("SELECT kind, status, diamonds, beans, created_at FROM referral_rewards WHERE referrer_id = ? AND status IN ('paid','capped') ORDER BY id DESC LIMIT 10", user.id)
  };
}
function adminReport({ days = 30, now = Date.now() } = {}) {
  const since = now - days * DAY;
  return {
    days,
    config: S.econConfig().referrals,
    beanUsd: S.econConfig().beanUsd,
    beansPerDiamond: S.econConfig().beansPerDiamond,
    totals: all('SELECT kind, status, COUNT(*) AS n, SUM(diamonds) AS diamonds, SUM(beans) AS beans FROM referral_rewards WHERE created_at > ? GROUP BY kind, status ORDER BY kind, status', since),
    top: all(`SELECT u.id, u.name, u.role, u.ref_code AS code,
        SUM(r.kind = 'visit') AS visits, SUM(r.kind = 'signup') AS signups, SUM(r.kind = 'purchase') AS purchases,
        SUM(r.status = 'blocked_self') AS blocked, SUM(r.diamonds) AS diamonds, SUM(r.beans) AS beans
      FROM referral_rewards r JOIN users u ON u.id = r.referrer_id WHERE r.created_at > ? GROUP BY u.id ORDER BY diamonds + beans DESC, visits DESC LIMIT 25`, since),
    recent: all(`SELECT r.id, r.kind, r.status, r.diamonds, r.beans, r.path, r.order_id, r.created_at, u.name AS referrer, u.role, n.name AS referred
      FROM referral_rewards r JOIN users u ON u.id = r.referrer_id LEFT JOIN users n ON n.id = r.referred_user_id ORDER BY r.id DESC LIMIT 50`)
  };
}

module.exports = { middleware, recordVisit, recordSignup, recordPurchase, statsFor, rulesFor, adminReport, referrerByCode, sameDevice, dayOf };

'use strict';
/* First-party page-view counter.
 * Every successful HTML page the server sends is logged once the response finishes: no client script,
 * no cookies, nothing an ad blocker can strip. Visitors are counted by a salted hash of IP + user agent,
 * so the raw IP is never stored. Crawlers are flagged and kept out of the visitor numbers, and so are
 * signed-in admins, so your own checks of the site do not inflate the counts. */
const path = require('node:path');
const crypto = require('node:crypto');
const { db, all, get, run } = require('./db');
const cfg = require('./config');

const DAY = 86400000;
const BOT_RE = /bot|crawl|spider|slurp|scrape|preview|facebookexternalhit|embedly|whatsapp|telegram|discord|curl|wget|python|httpclient|go-http|java\/|okhttp|axios|node-fetch|headless|phantom|lighthouse|pagespeed|monitor|uptime|pingdom|statuscake/i;
const SKIP_PREFIXES = ['/api/', '/go/', '/uploads/', '/assets/', '/shared/', '/media/'];
const SKIP_PAGES = new Set(['/admin', '/admin.html', '/studio', '/studio.html']);   // internal dashboards
const PAGE_EXT = new Set(['', '.html', '.htm']);

const insert = db.prepare('INSERT INTO pageviews (path, referrer, campaign, source, device, country, bot, user_id, visitor, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)');
const clip = (v, n) => String(v ?? '').slice(0, n);
const first = (v) => (Array.isArray(v) ? v[0] : v);

/* Salt for visitor hashes: CLICK_SALT when set, otherwise a random value generated once per install and kept in
   settings, so the hashes cannot be reversed by guessing IP + user-agent pairs against a known constant. */
let salt = null;
function visitorSalt() {
  if (salt) return salt;
  if (process.env.CLICK_SALT) return (salt = process.env.CLICK_SALT);
  run("INSERT OR IGNORE INTO settings (key, value, updated_at) VALUES ('pageview_salt', ?, ?)", crypto.randomBytes(32).toString('hex'), Date.now());
  return (salt = get("SELECT value FROM settings WHERE key = 'pageview_salt'").value);
}

function visitorHash(req) {
  return crypto.createHash('sha256').update(String(req.ip || '') + '|' + String(req.headers['user-agent'] || '') + visitorSalt()).digest('hex').slice(0, 16);
}

function deviceOf(ua) {
  if (/ipad|tablet|kindle|silk|playbook|(android(?!.*mobile))/i.test(ua)) return 'tablet';
  if (/mobi|iphone|ipod|android|blackberry|opera mini|iemobile/i.test(ua)) return 'mobile';
  return 'desktop';
}

function referrerOf(req) {
  const ref = req.headers.referer || req.headers.referrer;
  if (!ref) return '';
  try {
    const host = new URL(ref).hostname.toLowerCase().replace(/^www\./, '');
    const own = String(req.hostname || '').toLowerCase().replace(/^www\./, '');
    return host && host === own ? 'self' : clip(host, 120);
  } catch { return ''; }
}

/** True when this request is a page view worth counting (decided before the response is sent). */
function countable(req) {
  if (req.method !== 'GET') return false;
  const p = req.path;
  if (SKIP_PAGES.has(p) || SKIP_PREFIXES.some(x => p.startsWith(x))) return false;
  if (!PAGE_EXT.has(path.extname(p).toLowerCase())) return false;
  const purpose = String(req.headers['sec-purpose'] || req.headers.purpose || req.headers['x-moz'] || '');
  if (/prefetch|prerender/i.test(purpose)) return false;
  if (req.user && req.user.role === 'admin') return false;
  return true;
}

function record(req, res) {
  const status = res.statusCode;
  const html = String(res.getHeader('content-type') || '').startsWith('text/html');
  if (!((status >= 200 && status < 300 && html) || status === 304)) return;
  const ua = String(req.headers['user-agent'] || '');
  const q = req.query || {};
  insert.run(
    clip(req.path, 200),
    referrerOf(req),
    clip(first(q.utm_campaign) || first(q.c), 80),
    clip(first(q.utm_source) || first(q.s), 80),
    deviceOf(ua),
    clip(String(req.headers['cf-ipcountry'] || '').toUpperCase().replace(/[^A-Z]/g, ''), 2),
    !ua || BOT_RE.test(ua) ? 1 : 0,
    req.user ? req.user.id : null,
    visitorHash(req),
    Date.now()
  );
}

let warned = false;
/** Express middleware: mount after attachUser and before the routes. */
function middleware(req, res, next) {
  if (countable(req)) {
    res.on('finish', () => {
      try { record(req, res); } catch (e) { if (!warned) { warned = true; console.error('pageviews: could not record a view', e); } }
    });
  }
  next();
}

/** Delete rows older than the retention window. Returns the number of rows removed. */
function prune(days = cfg.PAGEVIEW_RETENTION_DAYS) {
  return Number(db.prepare('DELETE FROM pageviews WHERE created_at < ?').run(Date.now() - days * DAY).changes);
}

/** Prune now and once a day while `server` is open; the timer stops when the server closes. */
function startPruning(server) {
  prune();
  const timer = setInterval(() => { try { prune(); } catch (e) { console.error('pageviews: prune failed', e); } }, DAY);
  timer.unref();
  if (server) server.once('close', () => clearInterval(timer));
  return timer;
}

/** Dashboard numbers for the last `days` days, optionally for one page. */
function stats({ days = 30, page = '' } = {}) {
  const now = Date.now(), since = now - days * DAY;
  const scope = page ? ' AND path = ?' : '';
  const args = (from) => (page ? [from, page] : [from]);
  const human = (from) => [`created_at > ? AND bot = 0${scope}`, args(from)];
  const one = (sql, ...p) => (get(sql, ...p) || {}).v || 0;
  const [w, a] = human(since);
  const daily = all(`SELECT CAST((created_at - ?) / ? AS INTEGER) AS d, COUNT(*) AS views, COUNT(DISTINCT visitor) AS visitors FROM pageviews WHERE ${w} GROUP BY d`, since, DAY, ...a);
  const bucket = (k) => Array.from({ length: days }, (_, i) => (daily.find(x => x.d === i) || {})[k] || 0);
  const [w24, a24] = human(now - DAY), [w5, a5] = human(now - 5 * 60000);
  return {
    days, page,
    totals: {
      views: one(`SELECT COUNT(*) AS v FROM pageviews WHERE ${w}`, ...a),
      visitors: one(`SELECT COUNT(DISTINCT visitor) AS v FROM pageviews WHERE ${w}`, ...a),
      views24h: one(`SELECT COUNT(*) AS v FROM pageviews WHERE ${w24}`, ...a24),
      visitors24h: one(`SELECT COUNT(DISTINCT visitor) AS v FROM pageviews WHERE ${w24}`, ...a24),
      liveNow: one(`SELECT COUNT(DISTINCT visitor) AS v FROM pageviews WHERE ${w5}`, ...a5),
      bots: one(`SELECT COUNT(*) AS v FROM pageviews WHERE created_at > ? AND bot = 1${scope}`, ...a),
      allTime: one(`SELECT COUNT(*) AS v FROM pageviews WHERE bot = 0${page ? ' AND path = ?' : ''}`, ...(page ? [page] : []))
    },
    series: { views: bucket('views'), visitors: bucket('visitors') },
    pages: all(`SELECT path, COUNT(*) AS views, COUNT(DISTINCT visitor) AS visitors FROM pageviews WHERE ${w} GROUP BY path ORDER BY views DESC, path LIMIT 50`, ...a),
    referrers: all(`SELECT CASE WHEN referrer = '' THEN '(direct)' ELSE referrer END AS referrer, COUNT(*) AS views FROM pageviews WHERE ${w} AND referrer <> 'self' GROUP BY 1 ORDER BY views DESC LIMIT 15`, ...a),
    devices: all(`SELECT device, COUNT(*) AS views FROM pageviews WHERE ${w} GROUP BY device ORDER BY views DESC`, ...a),
    countries: all(`SELECT country, COUNT(*) AS views FROM pageviews WHERE ${w} AND country <> '' GROUP BY country ORDER BY views DESC LIMIT 15`, ...a),
    campaigns: all(`SELECT CASE WHEN campaign = '' THEN '(none)' ELSE campaign END AS campaign, CASE WHEN source = '' THEN '(direct)' ELSE source END AS source, COUNT(*) AS views FROM pageviews WHERE ${w} AND (campaign <> '' OR source <> '') GROUP BY campaign, source ORDER BY views DESC LIMIT 20`, ...a),
    recent: all(`SELECT path, referrer, device, country, created_at FROM pageviews WHERE bot = 0${scope} ORDER BY created_at DESC, id DESC LIMIT 30`, ...(page ? [page] : []))
  };
}

module.exports = { middleware, record, countable, visitorHash, deviceOf, prune, startPruning, stats, BOT_RE };

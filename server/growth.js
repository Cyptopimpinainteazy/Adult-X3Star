'use strict';
/* Growth layer: owned-audience email list, content-refresh signals, distribution log and repurposing kit.
 *
 * - Subscribers are collected with explicit, recorded consent and an 18+ confirmation. Nothing here sends
 *   email: the list is exported as CSV for the email service the owner chooses, and every row carries an
 *   unsubscribe link that works on this site.
 * - Content health ranks journal articles by age and recent human page views, so the oldest pages that
 *   still earn traffic are refreshed first.
 * - The distribution log records where content was posted and attributes later page views to it through
 *   the same utm_source / utm_campaign values the page-view counter already stores.
 * - The repurposing kit turns an article into UTM-tagged channel copy built only from the article's own
 *   title, description and headings. */
const crypto = require('node:crypto');
const { db, all, get, run } = require('./db');
const { ARTICLES, getArticle } = require('./content/articles');
const { HttpError, bad, str, EMAIL } = require('./routes/common');

const DAY = 86400000;
const LISTS = {
  creators: { label: 'Creator journal + Creator Launch Kit', kit: '/kit/creator-launch' },
  industry: { label: 'Industry journal (publishers, affiliates, hiring teams)', kit: null }
};
const CONSENT_TEXT = {
  creators: 'I am 18 or older and want x3STAR creator journal emails and the Creator Launch Kit. I can unsubscribe at any time.',
  industry: 'I am 18 or older and want x3STAR industry journal emails for publishers, affiliates and hiring teams. I can unsubscribe at any time.'
};
const CHANNELS = ['reddit', 'x', 'telegram', 'discord', 'forum', 'newsletter', 'directory', 'guest_post', 'podcast', 'video', 'other'];
const REFRESH_SOON_DAYS = 90, REFRESH_DUE_DAYS = 180;
const DEFAULT_WEEKLY_TARGET = 5;

db.exec(`
CREATE TABLE IF NOT EXISTS subscribers (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  email           TEXT NOT NULL,
  list            TEXT NOT NULL CHECK (list IN ('creators','industry')),
  status          TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','unsubscribed')),
  source_path     TEXT NOT NULL DEFAULT '',
  utm_source      TEXT NOT NULL DEFAULT '',
  utm_medium      TEXT NOT NULL DEFAULT '',
  utm_campaign    TEXT NOT NULL DEFAULT '',
  utm_content     TEXT NOT NULL DEFAULT '',
  consent_text    TEXT NOT NULL,
  consent_at      INTEGER NOT NULL,
  ip_hash         TEXT NOT NULL DEFAULT '',
  unsub_token     TEXT NOT NULL UNIQUE,
  user_id         INTEGER,
  created_at      INTEGER NOT NULL,
  updated_at      INTEGER NOT NULL,
  unsubscribed_at INTEGER,
  UNIQUE (email, list)
);
CREATE INDEX IF NOT EXISTS subscribers_list_status ON subscribers(list, status, created_at DESC);
CREATE TABLE IF NOT EXISTS distribution_posts (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  posted_at    INTEGER NOT NULL,
  channel      TEXT NOT NULL,
  url          TEXT NOT NULL DEFAULT '',
  target_path  TEXT NOT NULL,
  utm_source   TEXT NOT NULL DEFAULT '',
  utm_campaign TEXT NOT NULL DEFAULT '',
  note         TEXT NOT NULL DEFAULT '',
  created_by   INTEGER,
  created_at   INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS distribution_posts_posted ON distribution_posts(posted_at DESC);
`);

const clip = (v, n) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, n) : '');
const tag = v => clip(v, 80).toLowerCase().replace(/[^a-z0-9_.-]+/g, '_').replace(/^_+|_+$/g, '');
/* Same per-install salt as the page-view counter (CLICK_SALT, or a random value kept in settings), so a copy of the
   database cannot be reversed by hashing every IPv4 address. */
let salt = null;
function ipSalt() {
  if (salt) return salt;
  if (process.env.CLICK_SALT) return (salt = process.env.CLICK_SALT);
  run("INSERT OR IGNORE INTO settings (key, value, updated_at) VALUES ('pageview_salt', ?, ?)", crypto.randomBytes(32).toString('hex'), Date.now());
  return (salt = get("SELECT value FROM settings WHERE key = 'pageview_salt'").value);
}
const ipHash = req => crypto.createHash('sha256').update(String(req.ip || '') + '|growth|' + ipSalt()).digest('hex').slice(0, 16);

function sitePath(value, name = 'Page') {
  const s = str(value, name, 1, 200);
  if (!s.startsWith('/') || s.startsWith('//') || /[\s?#\\]/.test(s)) throw bad(`${name} must be a site path such as /blog/your-article`);
  return s;
}

/* ---------------- subscribers ---------------- */

/** Add a subscriber. Returns { created, token } — token only when this call created the row.
 *  The public form cannot confirm who owns an address, so it never re-activates an address that unsubscribed:
 *  anyone could otherwise undo a stranger's opt-out. Rows are exported as unconfirmed; the email service runs
 *  the confirmation (double opt-in) before regular sends. */
function subscribe(req, body = {}) {
  const list = typeof body.list === 'string' && Object.hasOwn(LISTS, body.list) ? body.list : null;
  if (!list) throw bad('Choose a valid list');
  const email = str(body.email, 'Email', 3, 160).toLowerCase();
  if (!EMAIL.test(email)) throw bad('Enter a valid email');
  if (body.consent !== true) throw bad('Tick the box to confirm you are 18+ and want these emails', 'consent_required');
  const campaign = body.campaign && typeof body.campaign === 'object' && !Array.isArray(body.campaign) ? body.campaign : {};
  let sourcePath = '';
  try { sourcePath = body.sourcePath ? sitePath(body.sourcePath, 'Source page') : ''; } catch { sourcePath = ''; }
  const now = Date.now();
  const existing = get('SELECT id, status FROM subscribers WHERE email = ? AND list = ?', email, list);
  if (existing) return { created: false, token: null, list };   // active or opted out: same answer, no change
  const token = crypto.randomBytes(24).toString('hex');
  run(`INSERT INTO subscribers (email, list, source_path, utm_source, utm_medium, utm_campaign, utm_content, consent_text, consent_at, ip_hash, unsub_token, user_id, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    email, list, sourcePath, clip(campaign.utm_source, 80), clip(campaign.utm_medium, 80), clip(campaign.utm_campaign, 80), clip(campaign.utm_content, 80), CONSENT_TEXT[list], now, ipHash(req), token, req.user ? req.user.id : null, now, now);
  return { created: true, token, list };
}

const TOKEN_RE = /^[a-f0-9]{48}$/;
function byToken(token) {
  return typeof token === 'string' && TOKEN_RE.test(token) ? get('SELECT id, email, list, status FROM subscribers WHERE unsub_token = ?', token) : null;
}
function unsubscribe(token) {
  const row = byToken(token);
  if (!row) throw new HttpError(404, 'not_found', 'This unsubscribe link is not valid. It may have been replaced by a newer signup.');
  if (row.status !== 'unsubscribed') run("UPDATE subscribers SET status = 'unsubscribed', unsubscribed_at = ?, updated_at = ? WHERE id = ?", Date.now(), Date.now(), row.id);
  return { list: row.list };
}
function maskEmail(email) {
  const [user, domain] = String(email).split('@');
  return (user.length <= 2 ? user[0] + '*' : user.slice(0, 2) + '***') + '@' + domain;
}

function subscriberStats() {
  const now = Date.now();
  const counts = all('SELECT list, status, COUNT(*) AS n FROM subscribers GROUP BY list, status');
  const n = (list, status) => (counts.find(c => c.list === list && c.status === status) || {}).n || 0;
  const daily = all('SELECT CAST((created_at - ?) / ? AS INTEGER) AS d, COUNT(*) AS v FROM subscribers WHERE created_at > ? GROUP BY d', now - 30 * DAY, DAY, now - 30 * DAY);
  return {
    lists: Object.entries(LISTS).map(([id, l]) => ({ id, label: l.label, active: n(id, 'active'), unsubscribed: n(id, 'unsubscribed') })),
    series: Array.from({ length: 30 }, (_, i) => (daily.find(x => x.d === i) || {}).v || 0),
    bySource: all("SELECT CASE WHEN source_path = '' THEN '(unknown)' ELSE source_path END AS page, COUNT(*) AS n FROM subscribers WHERE status = 'active' GROUP BY 1 ORDER BY n DESC LIMIT 15"),
    byCampaign: all("SELECT utm_source AS source, utm_campaign AS campaign, COUNT(*) AS n FROM subscribers WHERE status = 'active' AND (utm_source <> '' OR utm_campaign <> '') GROUP BY 1, 2 ORDER BY n DESC LIMIT 15")
  };
}
function listSubscribers({ list = '', status = '', limit = 200 } = {}) {
  const where = [], args = [];
  if (list) { if (!Object.hasOwn(LISTS, list)) throw bad('Unknown list'); where.push('list = ?'); args.push(list); }
  if (status) { if (!['active', 'unsubscribed'].includes(status)) throw bad('Unknown status'); where.push('status = ?'); args.push(status); }
  return all(`SELECT id, email, list, status, source_path, utm_source, utm_campaign, consent_at, created_at, unsubscribed_at FROM subscribers ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY created_at DESC, id DESC LIMIT ?`, ...args, Math.max(1, Math.min(1000, limit)));
}
function deleteSubscriber(id) {
  const row = get('SELECT id, email, list FROM subscribers WHERE id = ?', id);
  if (!row) throw new HttpError(404, 'not_found', 'Subscriber not found');
  run('DELETE FROM subscribers WHERE id = ?', id);
  return row;
}

/* CSV cells: quoted, and formula-leading characters neutralised so a spreadsheet never executes a cell. */
const csvCell = v => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
function subscribersCsv({ list = '', origin }) {
  if (list && !Object.hasOwn(LISTS, list)) throw bad('Unknown list');
  const rows = all(`SELECT email, list, consent_at, consent_text, source_path, utm_source, utm_medium, utm_campaign, utm_content, unsub_token FROM subscribers WHERE status = 'active'${list ? ' AND list = ?' : ''} ORDER BY created_at, id`, ...(list ? [list] : []));
  const header = ['email', 'list', 'consented_at_utc', 'consent_text', 'signup_page', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'unsubscribe_url', 'email_confirmed'];
  const lines = rows.map(r => [r.email, r.list, new Date(r.consent_at).toISOString(), r.consent_text, r.source_path, r.utm_source, r.utm_medium, r.utm_campaign, r.utm_content, origin + '/unsubscribe?t=' + r.unsub_token, 'no'].map(csvCell).join(','));
  return { csv: '﻿' + [header.map(csvCell).join(','), ...lines].join('\r\n') + '\r\n', count: rows.length };
}

/* ---------------- content health ---------------- */

const ageDays = (date, now) => Math.max(0, Math.floor((now - Date.parse(date + 'T00:00:00Z')) / DAY));
function contentHealth({ days = 90, now = Date.now() } = {}) {
  const since = now - days * DAY;
  const views = new Map(all("SELECT path, COUNT(*) AS views, COUNT(DISTINCT visitor) AS visitors FROM pageviews WHERE bot = 0 AND created_at > ? AND path LIKE '/blog/%' GROUP BY path", since).map(r => [r.path, r]));
  const rows = ARTICLES.map(a => {
    const v = views.get('/blog/' + a.slug) || { views: 0, visitors: 0 };
    const age = ageDays(a.updated, now);
    const status = age >= REFRESH_DUE_DAYS ? 'due' : age >= REFRESH_SOON_DAYS ? 'soon' : 'fresh';
    return { slug: a.slug, path: '/blog/' + a.slug, title: a.title, audience: a.audience || 'creators', category: a.category, published: a.published, updated: a.updated, ageDays: age, views: v.views, visitors: v.visitors, status,
      priority: Math.round(v.views * Math.min(3, age / REFRESH_DUE_DAYS) * 100) / 100 };
  });
  const order = { due: 0, soon: 1, fresh: 2 };
  rows.sort((x, y) => order[x.status] - order[y.status] || y.priority - x.priority || y.views - x.views || x.slug.localeCompare(y.slug));
  return { days, refreshSoonDays: REFRESH_SOON_DAYS, refreshDueDays: REFRESH_DUE_DAYS, counts: { due: rows.filter(r => r.status === 'due').length, soon: rows.filter(r => r.status === 'soon').length, fresh: rows.filter(r => r.status === 'fresh').length }, zeroViews: rows.filter(r => !r.views).length, articles: rows };
}

/* ---------------- distribution log ---------------- */

function weeklyTarget() {
  const row = get("SELECT value FROM settings WHERE key = 'growth_weekly_target'");
  const n = row ? Number(row.value) : DEFAULT_WEEKLY_TARGET;
  return Number.isInteger(n) && n >= 0 ? n : DEFAULT_WEEKLY_TARGET;
}
function setWeeklyTarget(n) {
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 0 || n > 200) throw bad('Weekly target must be a whole number between 0 and 200');
  run("INSERT INTO settings (key, value, updated_at) VALUES ('growth_weekly_target', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at", String(n), Date.now());
  return n;
}
/** Monday 00:00 UTC of the week containing `ts`. */
function weekStart(ts) {
  const d = new Date(ts); const day = (d.getUTCDay() + 6) % 7;
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day);
}

function addPost(body, actorId) {
  const channel = typeof body.channel === 'string' && CHANNELS.includes(body.channel) ? body.channel : null;
  if (!channel) throw bad('Choose a channel: ' + CHANNELS.join(', '));
  const target = sitePath(body.targetPath, 'Promoted page');
  let url = '';
  if (body.url) {
    url = str(body.url, 'Post URL', 0, 500);
    let parsed; try { parsed = new URL(url); } catch { throw bad('Post URL must be a full https:// link'); }
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) throw bad('Post URL must be a full https:// link');
    url = parsed.href;
  }
  let postedAt = Date.now();
  if (body.postedAt) {
    postedAt = Date.parse(String(body.postedAt));
    if (!Number.isFinite(postedAt) || postedAt > Date.now() + DAY || postedAt < Date.now() - 400 * DAY) throw bad('Posted date must be within the last 400 days');
  }
  const source = tag(body.utmSource) || channel;
  const campaign = tag(body.utmCampaign);
  const info = run('INSERT INTO distribution_posts (posted_at, channel, url, target_path, utm_source, utm_campaign, note, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?)', postedAt, channel, url, target, source, campaign, str(body.note || '', 'Note', 0, 500), actorId ?? null, Date.now());
  return Number(info.lastInsertRowid);
}
function deletePost(id) {
  const row = get('SELECT * FROM distribution_posts WHERE id = ?', id);
  if (!row) throw new HttpError(404, 'not_found', 'Post not found');
  run('DELETE FROM distribution_posts WHERE id = ?', id);
  return row;
}
function distribution({ now = Date.now() } = {}) {
  const posts = all('SELECT * FROM distribution_posts ORDER BY posted_at DESC, id DESC LIMIT 200');
  // Each post owns the matching visits from its post time until the next post with the same page and tags,
  // so two posts of the same link never both claim one visit and the channel totals can be summed.
  const viewsFor = db.prepare(`SELECT COUNT(*) AS views, COUNT(DISTINCT visitor) AS visitors FROM pageviews WHERE bot = 0 AND path = ? AND created_at >= ? AND created_at < ? AND source = ? AND (? = '' OR campaign = ?)`);
  const nextFor = db.prepare(`SELECT MIN(posted_at) AS t FROM distribution_posts WHERE target_path = ? AND utm_source = ? AND utm_campaign = ? AND (posted_at > ? OR (posted_at = ? AND id > ?))`);
  const rows = posts.map(p => {
    const until = nextFor.get(p.target_path, p.utm_source, p.utm_campaign, p.posted_at, p.posted_at, p.id).t ?? Number.MAX_SAFE_INTEGER;
    return { ...p, attributedUntil: until === Number.MAX_SAFE_INTEGER ? null : until, attributed: viewsFor.get(p.target_path, p.posted_at, until, p.utm_source, p.utm_campaign, p.utm_campaign) };
  });
  const thisWeek = weekStart(now);
  const weeks = Array.from({ length: 8 }, (_, i) => {
    const from = thisWeek - (7 - i) * 7 * DAY, to = from + 7 * DAY;
    return { weekOf: new Date(from).toISOString().slice(0, 10), posts: posts.filter(p => p.posted_at >= from && p.posted_at < to).length };
  });
  const byChannel = {};
  for (const r of rows) { const c = byChannel[r.channel] ||= { channel: r.channel, posts: 0, views: 0, visitors: 0 }; c.posts++; c.views += r.attributed.views; c.visitors += r.attributed.visitors; }
  return { target: weeklyTarget(), thisWeek: weeks[7].posts, weeks, channels: CHANNELS, byChannel: Object.values(byChannel).sort((a, b) => b.views - a.views || b.posts - a.posts), posts: rows };
}

/* ---------------- repurposing kit ---------------- */

function utmUrl(origin, path, { source, medium, campaign, content }) {
  const u = new URL(origin + path);
  if (source) u.searchParams.set('utm_source', source);
  if (medium) u.searchParams.set('utm_medium', medium);
  if (campaign) u.searchParams.set('utm_campaign', campaign);
  if (content) u.searchParams.set('utm_content', content);
  return u.href;
}
const firstSentence = text => { const m = String(text || '').match(/^(.+?[.!?])(\s|$)/); return (m ? m[1] : String(text || '')).trim(); };
function fit(text, max) { return text.length <= max ? text : text.slice(0, max - 1).replace(/\s+\S*$/, '') + '…'; }

/** X counts every link as 23 characters, whatever its length. */
const X_LINK = 23, X_MAX = 280;
function repurpose(slug, origin) {
  const a = getArticle(slug);
  if (!a) throw new HttpError(404, 'not_found', 'Article not found');
  const path = '/blog/' + a.slug, campaign = 'journal';
  const link = (source, medium = 'social') => utmUrl(origin, path, { source, medium, campaign, content: a.slug });
  const links = { canonical: origin + path, x: link('x'), reddit: link('reddit'), telegram: link('telegram'), discord: link('discord'), forum: link('forum'), newsletter: link('newsletter', 'email') };
  const points = a.sections.map(s => ({ heading: s.heading, line: firstSentence(s.paragraphs && s.paragraphs[0]) }));
  const xPost = fit(`${a.title}\n\n${a.description}`, X_MAX - X_LINK - 2) + '\n\n' + links.x;
  const thread = [fit(`${a.title} 🧵`, X_MAX), ...points.slice(0, 5).map((p, i) => fit(`${i + 1}/ ${p.heading}\n\n${p.line}`, X_MAX)), fit('Full guide:', X_MAX - X_LINK - 1) + ' ' + links.x];
  const reddit = { title: fit(a.title, 300), body: `${a.description}\n\n${points.map(p => `- **${p.heading}**: ${p.line}`).join('\n')}\n\nFull guide (free, no signup): ${links.reddit}\n\nDisclosure: I work on x3STAR, which publishes this guide.` };
  const tg = s => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));   // Telegram HTML parse mode
  const telegram = `<b>${tg(a.title)}</b>\n\n${tg(a.description)}\n\n${tg(links.telegram)}`;
  const newsletter = { subject: fit(a.title, 90), preview: fit(a.description, 140), body: `${a.description}\n\nInside:\n${points.map(p => `• ${p.heading}`).join('\n')}\n\nRead it: ${links.newsletter}` };
  return { slug: a.slug, title: a.title, audience: a.audience || 'creators', links, snippets: { xPost, thread, reddit, telegram, newsletter, discord: `**${a.title}**\n${a.description}\n${links.discord}` },
    notes: ['Check each community’s self-promotion and adult-content rules before posting; many forbid links or require a promo thread.', 'Keep the disclosure line on community posts. Log each post under Distribution so its visits are attributed.'] };
}

module.exports = { LISTS, CONSENT_TEXT, CHANNELS, REFRESH_SOON_DAYS, REFRESH_DUE_DAYS, subscribe, unsubscribe, byToken, maskEmail, subscriberStats, listSubscribers, deleteSubscriber, subscribersCsv, contentHealth, weeklyTarget, setWeeklyTarget, weekStart, addPost, deletePost, distribution, repurpose, utmUrl, csvCell };

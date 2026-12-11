'use strict';
/* Growth layer: email signup/unsubscribe, lead-magnet page, share/social metadata, content health,
   distribution attribution, repurposing kit and the admin endpoints' access control. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

// Throwaway credentials for a temporary database, generated per run so no fixed value lives in the repo.
const ADMIN_PASS = crypto.randomBytes(18).toString('base64url'), FAN_PASS = crypto.randomBytes(18).toString('base64url');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'x3s-growth-'));
Object.assign(process.env, { DATA_DIR: dir, DB_FILE: path.join(dir, 'growth.db'), SITE_URL: 'https://www.x3star.example', SEED_DEMO: '0', DEMO_TRAFFIC: '0', ADMIN_EMAIL: 'growth-admin@test.local', ADMIN_PASSWORD: ADMIN_PASS, COOKIE_SECURE: '0' });
const { start } = require('../server/index.js');
const G = require('../server/growth');
const D = require('../server/db');
const { ARTICLES } = require('../server/content/articles');
const { checkSeo } = require('../scripts/check-seo');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';
const DAY = 86400000;
let server, base, adminCookie = '', fanCookie = '';
const post = (url, body, cookie = '') => fetch(base + url, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify(body) });
const page = async (url) => { const res = await fetch(base + url, { headers: { 'user-agent': UA }, redirect: 'manual' }); return { res, html: await res.text() }; };
const adminGet = async (url, cookie = adminCookie) => { const res = await fetch(base + url, { headers: { cookie } }); return { status: res.status, res, text: await res.text() }; };
const fakeReq = { ip: '203.0.113.9', user: null };

test.before(async () => {
  server = await start(0, '127.0.0.1');
  base = `http://127.0.0.1:${server.address().port}`;
  const res = await post('/api/auth/login', { email: 'growth-admin@test.local', password: ADMIN_PASS });
  assert.equal(res.status, 200);
  adminCookie = res.headers.get('set-cookie').split(';')[0];
  const reg = await post('/api/auth/register', { email: 'fan-growth@test.local', name: 'fangrowth', password: FAN_PASS, adult: true });
  assert.ok([200, 201].includes(reg.status), 'fan registration');
  fanCookie = reg.headers.get('set-cookie').split(';')[0];
});
test.after(async () => { await new Promise(r => server.close(r)); D.db.close(); fs.rmSync(dir, { recursive: true, force: true }); });

test('signup requires consent and a valid list, normalises email and is idempotent', async () => {
  let res = await post('/api/subscribe', { list: 'creators', email: 'reader@example.org' });
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error.code, 'consent_required');
  res = await post('/api/subscribe', { list: 'fans', email: 'reader@example.org', consent: true });
  assert.equal(res.status, 400);
  res = await post('/api/subscribe', { list: 'creators', email: 'not-an-email', consent: true });
  assert.equal(res.status, 400);

  res = await post('/api/subscribe', { list: 'creators', email: ' Reader@Example.ORG ', consent: true, sourcePath: '/blog/creator-application-checklist', campaign: { utm_source: 'reddit', utm_campaign: 'journal' } });
  assert.equal(res.status, 201);
  const first = await res.json();
  assert.equal(first.kit, '/kit/creator-launch');
  assert.match(first.unsubscribe, /^\/unsubscribe\?t=[a-f0-9]{48}$/);
  const row = D.get("SELECT * FROM subscribers WHERE email = 'reader@example.org'");
  assert.equal(row.list, 'creators');
  assert.equal(row.status, 'active');
  assert.equal(row.source_path, '/blog/creator-application-checklist');
  assert.equal(row.utm_source, 'reddit');
  assert.match(row.consent_text, /18 or older/);
  assert.notEqual(row.ip_hash, '');

  res = await post('/api/subscribe', { list: 'creators', email: 'reader@example.org', consent: true });
  assert.equal(res.status, 201);
  assert.equal((await res.json()).unsubscribe, null, 'an existing active subscriber gets no new token');
  assert.equal(D.get("SELECT COUNT(*) AS n FROM subscribers WHERE email = 'reader@example.org'").n, 1);
  // Same email on the other list is a separate consent.
  res = await post('/api/subscribe', { list: 'industry', email: 'reader@example.org', consent: true });
  assert.equal(res.status, 201);
  assert.equal((await res.json()).kit, null);
});

test('honeypot submissions look successful but store nothing', async () => {
  const before = D.get('SELECT COUNT(*) AS n FROM subscribers').n;
  const res = await post('/api/subscribe', { list: 'creators', email: 'bot@example.org', consent: true, website: 'http://spam.example' });
  assert.equal(res.status, 201);
  assert.equal(D.get('SELECT COUNT(*) AS n FROM subscribers').n, before);
});

test('unsubscribe page and API: valid token, unknown token, and the public form cannot undo an opt-out', async () => {
  const { token } = G.subscribe(fakeReq, { list: 'creators', email: 'leaver@example.org', consent: true });
  let { res, html } = await page('/unsubscribe?t=' + token);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('x-robots-tag'), /noindex/);
  assert.equal(res.headers.get('referrer-policy'), 'no-referrer');
  assert.match(html, /le\*\*\*@example\.org/);
  assert.doesNotMatch(html, /leaver@example\.org/, 'full address is never printed on the page');
  assert.match(html, /data-unsubscribe=/);

  ({ res } = await page('/unsubscribe?t=' + 'f'.repeat(48)));
  assert.equal(res.status, 404);
  assert.equal((await post('/api/unsubscribe', { token: 'nope' })).status, 404);

  assert.equal((await post('/api/unsubscribe', { token })).status, 200);
  assert.equal(D.get("SELECT status FROM subscribers WHERE email = 'leaver@example.org'").status, 'unsubscribed');
  ({ html } = await page('/unsubscribe?t=' + token));
  assert.match(html, /You’re unsubscribed/);

  const resub = await post('/api/subscribe', { list: 'creators', email: 'leaver@example.org', consent: true });
  assert.equal(resub.status, 201, 'same answer as any signup, so the form reveals nothing');
  assert.equal((await resub.json()).unsubscribe, null);
  assert.equal(D.get("SELECT status FROM subscribers WHERE email = 'leaver@example.org'").status, 'unsubscribed', 'a stranger cannot re-activate an opted-out address');
  assert.ok(G.byToken(token), 'the original unsubscribe link keeps working');
});

test('articles carry the social card, tagged share links and the right signup list', async () => {
  const creator = ARTICLES.find(a => (a.audience || 'creators') === 'creators');
  const industry = ARTICLES.find(a => a.audience === 'affiliates');
  let { res, html } = await page('/blog/' + creator.slug);
  assert.equal(res.status, 200);
  assert.match(html, /<meta property="og:image" content="https:\/\/www\.x3star\.example\/assets\/og\/x3star-card\.png">/);
  assert.match(html, /<meta property="og:image:width" content="1200">/);
  assert.match(html, /<meta name="twitter:card" content="summary_large_image">/);
  assert.match(html, /data-subscribe="creators"/);
  assert.match(html, /<script src="\/assets\/growth\.js" defer><\/script>/);
  const shares = [...html.matchAll(/data-share="(x|reddit|telegram)"/g)].map(m => m[1]);
  assert.deepEqual(shares, ['x', 'reddit', 'telegram']);
  const xHref = html.match(/href="([^"]+)"[^>]*data-share="x"/)[1].replace(/&amp;/g, '&');
  const shared = new URL(new URL(xHref).searchParams.get('url'));
  assert.equal(shared.origin + shared.pathname, 'https://www.x3star.example/blog/' + creator.slug);
  assert.equal(shared.searchParams.get('utm_source'), 'x');
  assert.equal(shared.searchParams.get('utm_medium'), 'share');
  assert.equal(shared.searchParams.get('utm_content'), creator.slug);
  assert.match(html, /rel="noopener noreferrer"/);

  ({ html } = await page('/blog/' + industry.slug));
  assert.match(html, /data-subscribe="industry"/);
  ({ html } = await page('/blog/topics/hiring'));
  assert.match(html, /data-subscribe="industry"/);
  ({ html } = await page('/casting'));
  assert.match(html, /data-subscribe="creators" data-source-path="\/casting"/);
  ({ html } = await page('/'));
  assert.match(html, /summary_large_image/, 'the home page shares the social card');

  const png = await fetch(base + '/assets/og/x3star-card.png');
  assert.equal(png.status, 200);
  const buf = Buffer.from(await png.arrayBuffer());
  assert.equal(buf.readUInt32BE(16), 1200);
  assert.equal(buf.readUInt32BE(20), 630);
});

test('the Creator Launch Kit is a noindex page outside the sitemap that links to real guides', async () => {
  const { res, html } = await page('/kit/creator-launch');
  assert.equal(res.status, 200);
  assert.match(res.headers.get('x-robots-tag'), /noindex/);
  assert.match(html, /content="noindex,follow"/);
  const guides = [...html.matchAll(/href="\/blog\/([a-z0-9-]+)"/g)].map(m => m[1]);
  assert.ok(guides.length >= 7);
  for (const slug of guides) assert.ok(ARTICLES.some(a => a.slug === slug), 'kit links an existing guide: ' + slug);
  assert.ok([...html.matchAll(/type="checkbox"/g)].length >= 25);
  const sitemap = await (await fetch(base + '/sitemap.xml')).text();
  assert.doesNotMatch(sitemap, /\/kit\/|\/unsubscribe/);
});

test('the sitemap still passes the SEO gate with the new blocks', async () => {
  const report = await checkSeo(base);
  assert.equal(report.ok, true);
  assert.ok(report.pagesChecked > 60);
});

test('admin growth endpoints are admin-only', async () => {
  for (const url of ['/api/admin/growth/subscribers', '/api/admin/growth/subscribers.csv', '/api/admin/growth/content', '/api/admin/growth/distribution', '/api/admin/growth/kit/' + ARTICLES[0].slug]) {
    assert.equal((await adminGet(url, '')).status, 401, url);
    assert.equal((await adminGet(url, fanCookie)).status, 403, url);
  }
  assert.equal((await post('/api/admin/growth/distribution', { channel: 'x', targetPath: '/blog' }, fanCookie)).status, 403);
});

test('subscriber report and CSV export: consent fields, unsubscribe links, formula-safe cells', async () => {
  G.subscribe(fakeReq, { list: 'industry', email: '=hyperlink@example.org', consent: true, sourcePath: '/blog/topics/affiliates' });
  const { status, text } = await adminGet('/api/admin/growth/subscribers?list=industry');
  assert.equal(status, 200);
  const data = JSON.parse(text);
  assert.ok(data.lists.find(l => l.id === 'industry').active >= 2);
  assert.ok(data.rows.every(r => r.list === 'industry'));

  const csv = await adminGet('/api/admin/growth/subscribers.csv?list=industry');
  assert.equal(csv.status, 200);
  assert.match(csv.res.headers.get('content-type'), /^text\/csv/);
  assert.match(csv.res.headers.get('content-disposition'), /attachment; filename="x3star-subscribers-industry-\d{4}-\d{2}-\d{2}\.csv"/);
  const lines = csv.text.replace(/^﻿/, '').trim().split('\r\n');
  assert.match(lines[0], /^"email","list","consented_at_utc","consent_text"/);
  assert.ok(lines.some(l => l.startsWith(`"'=hyperlink@example.org"`)), 'formula-leading cells are neutralised');
  assert.match(lines[0], /"unsubscribe_url","email_confirmed"$/);
  assert.ok(lines.slice(1).every(l => /"https:\/\/www\.x3star\.example\/unsubscribe\?t=[a-f0-9]{48}","no"$/.test(l)));
  assert.ok(D.get("SELECT 1 FROM audit WHERE action = 'growth.subscribers_export'"));
  assert.equal((await adminGet('/api/admin/growth/subscribers?list=bogus')).status, 400);

  const id = D.get("SELECT id FROM subscribers WHERE email = '=hyperlink@example.org'").id;
  const del = await fetch(base + '/api/admin/growth/subscribers/' + id, { method: 'DELETE', headers: { cookie: adminCookie } });
  assert.equal(del.status, 200);
  assert.equal(D.get('SELECT 1 FROM subscribers WHERE id = ?', id), undefined);
  assert.equal(D.get("SELECT data FROM audit WHERE action = 'growth.subscriber_delete' ORDER BY id DESC").data.includes('hyperlink@'), false, 'audit keeps only a masked address');
});

test('content health flags old articles first and ranks them by recent human views', () => {
  const [a, b] = ARTICLES;
  const now = Date.parse(a.updated + 'T00:00:00Z') + 400 * DAY;
  const insert = D.db.prepare("INSERT INTO pageviews (path, referrer, campaign, source, device, country, bot, user_id, visitor, created_at) VALUES (?, '', '', '', 'desktop', '', ?, NULL, ?, ?)");
  for (let i = 0; i < 5; i++) insert.run('/blog/' + a.slug, 0, 'v' + i, now - DAY);
  for (let i = 0; i < 9; i++) insert.run('/blog/' + b.slug, 1, 'bot' + i, now - DAY);        // crawlers never count
  const report = G.contentHealth({ days: 90, now });
  const rowA = report.articles.find(r => r.slug === a.slug), rowB = report.articles.find(r => r.slug === b.slug);
  assert.equal(rowA.views, 5);
  assert.equal(rowB.views, 0);
  assert.equal(rowA.status, 'due');
  assert.ok(report.articles.indexOf(rowA) < report.articles.indexOf(rowB) || rowB.status !== 'due');
  assert.equal(report.articles[0].status, 'due');
  assert.ok(report.articles[0].priority >= rowA.priority);
  const fresh = G.contentHealth({ days: 90, now: Date.parse(a.updated + 'T00:00:00Z') + DAY });
  assert.equal(fresh.articles.find(r => r.slug === a.slug).status, 'fresh');
});

test('distribution log validates input and attributes only matching tagged visits after the post', async () => {
  const target = '/blog/' + ARTICLES[1].slug;
  for (const bad of [{ channel: 'myspace', targetPath: target }, { channel: 'x', targetPath: 'https://evil.example/' }, { channel: 'x', targetPath: '//evil.example' }, { channel: 'x', targetPath: target, url: 'javascript:alert(1)' }, { channel: 'x', targetPath: target, postedAt: '1999-01-01' }]) {
    assert.equal((await post('/api/admin/growth/distribution', bad, adminCookie)).status, 400, JSON.stringify(bad));
  }
  const postedAt = Math.max(G.weekStart(Date.now()), Date.now() - 2 * 3600000);   // always inside the current week
  const res = await post('/api/admin/growth/distribution', { channel: 'reddit', targetPath: target, url: 'https://www.reddit.com/r/example/comments/abc/', utmCampaign: 'Journal Dec', postedAt: new Date(postedAt).toISOString() }, adminCookie);
  assert.equal(res.status, 201);
  const row = D.get('SELECT * FROM distribution_posts WHERE id = ?', (await res.json()).id);
  assert.equal(row.utm_source, 'reddit', 'source defaults to the channel');
  assert.equal(row.utm_campaign, 'journal_dec', 'tags are normalised');

  const insert = D.db.prepare("INSERT INTO pageviews (path, referrer, campaign, source, device, country, bot, user_id, visitor, created_at) VALUES (?, '', ?, ?, 'desktop', '', ?, NULL, ?, ?)");
  insert.run(target, 'journal_dec', 'reddit', 0, 'a', postedAt + 1000);          // counts
  insert.run(target, 'journal_dec', 'reddit', 0, 'a', postedAt + 2000);          // counts (same visitor)
  insert.run(target, 'journal_dec', 'reddit', 0, 'g', postedAt + 9000);          // after a re-post: belongs to the re-post
  insert.run(target, 'journal_dec', 'reddit', 0, 'b', postedAt - 1000);          // before the post
  insert.run(target, 'other', 'reddit', 0, 'c', postedAt + 1000);                // other campaign
  insert.run(target, 'journal_dec', 'x', 0, 'd', postedAt + 1000);               // other source
  insert.run(target, 'journal_dec', 'reddit', 1, 'e', postedAt + 1000);          // crawler
  insert.run('/blog', 'journal_dec', 'reddit', 0, 'f', postedAt + 1000);         // other page
  const repost = await post('/api/admin/growth/distribution', { channel: 'reddit', targetPath: target, utmCampaign: 'journal_dec', postedAt: new Date(postedAt + 5000).toISOString() }, adminCookie);
  assert.equal(repost.status, 201);
  const repostId = (await repost.json()).id;
  const data = JSON.parse((await adminGet('/api/admin/growth/distribution')).text);
  const logged = data.posts.find(p => p.id === row.id), again = data.posts.find(p => p.id === repostId);
  assert.deepEqual(logged.attributed, { views: 2, visitors: 1 }, 'the first post stops counting when the same link is posted again');
  assert.equal(logged.attributedUntil, postedAt + 5000);
  assert.deepEqual(again.attributed, { views: 1, visitors: 1 });
  assert.equal(data.byChannel.find(c => c.channel === 'reddit').views, 3, 'channel totals never double count a visit');
  assert.equal(data.target, 5);
  assert.equal(data.thisWeek, 2);
  await fetch(base + '/api/admin/growth/distribution/' + repostId, { method: 'DELETE', headers: { cookie: adminCookie } });
  assert.equal(data.weeks.length, 8);

  const put = await fetch(base + '/api/admin/growth/distribution/target', { method: 'PUT', headers: { 'content-type': 'application/json', cookie: adminCookie }, body: JSON.stringify({ target: 12 }) });
  assert.equal(put.status, 200);
  assert.equal(G.weeklyTarget(), 12);
  for (const target of [-1, null, '', '7', 2.5]) {
    const badPut = await fetch(base + '/api/admin/growth/distribution/target', { method: 'PUT', headers: { 'content-type': 'application/json', cookie: adminCookie }, body: JSON.stringify({ target }) });
    assert.equal(badPut.status, 400, JSON.stringify(target));
  }
  assert.equal(G.weeklyTarget(), 12, 'rejected values never overwrite the target');
  const del = await fetch(base + '/api/admin/growth/distribution/' + row.id, { method: 'DELETE', headers: { cookie: adminCookie } });
  assert.equal(del.status, 200);
});

test('weekStart is Monday 00:00 UTC', () => {
  assert.equal(new Date(G.weekStart(Date.parse('2026-12-10T17:00:00Z'))).toISOString(), '2026-12-07T00:00:00.000Z');
  assert.equal(new Date(G.weekStart(Date.parse('2026-12-13T23:59:00Z'))).toISOString(), '2026-12-07T00:00:00.000Z');
  assert.equal(new Date(G.weekStart(Date.parse('2026-12-14T00:00:00Z'))).toISOString(), '2026-12-14T00:00:00.000Z');
});

test('repurposing kit: X post fits, every link is tagged, disclosure kept, Telegram text escaped', async () => {
  for (const article of ARTICLES) {
    const kit = G.repurpose(article.slug, 'https://www.x3star.example');
    const text = kit.snippets.xPost.replace(kit.links.x, 'x'.repeat(23));
    assert.ok(text.length <= 280, article.slug + ' X post is ' + text.length);
    for (const post of kit.snippets.thread) assert.ok(post.replace(kit.links.x, 'x'.repeat(23)).length <= 280, article.slug + ' thread post');
    assert.match(kit.snippets.reddit.body, /Disclosure: I work on x3STAR/);
    for (const [channel, url] of Object.entries(kit.links)) {
      const u = new URL(url);
      assert.equal(u.pathname, '/blog/' + article.slug);
      if (channel !== 'canonical') { assert.equal(u.searchParams.get('utm_source'), channel); assert.equal(u.searchParams.get('utm_content'), article.slug); }
    }
    assert.doesNotMatch(kit.snippets.telegram.replace(/<\/?b>/g, ''), /<|>/);
  }
  const res = await adminGet('/api/admin/growth/kit/' + ARTICLES[0].slug);
  assert.equal(res.status, 200);
  assert.equal(JSON.parse(res.text).links.canonical, 'https://www.x3star.example/blog/' + ARTICLES[0].slug);
  assert.equal((await adminGet('/api/admin/growth/kit/not-a-real-article')).status, 404);
});

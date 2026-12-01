'use strict';
/* Public editorial routes against a real HTTP server and temporary SQLite. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { ARTICLES } = require('../server/content/articles');
const visibleText = html => html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '').replace(/<[^>]*>/g, ' ').replace(/&(amp|lt|gt|quot|#39);/g, (_, name) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" }[name])).replace(/\s+/g, ' ');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'x3-editorial-'));
Object.assign(process.env, { DATA_DIR: dir, DB_FILE: path.join(dir, 'editorial.db'), SITE_URL: 'https://creators.example', SEED_DEMO: '0', DEMO_TRAFFIC: '0', ADMIN_EMAIL: 'editorial-admin@example.test', ADMIN_PASSWORD: 'editorial-test-only-123', COOKIE_SECURE: '0' });
require('../server/seed').seed({ quiet: true });
const { start } = require('../server/index');
let server, base;
test.before(async () => { server = await start(0, '127.0.0.1'); base = `http://127.0.0.1:${server.address().port}`; });
test.after(async () => { await new Promise(r => server.close(r)); require('../server/db').db.close(); fs.rmSync(dir, { recursive: true, force: true }); });

test('casting hub is crawlable and offers every US state with a direct application', async () => {
  const res = await fetch(base + '/casting?utm_source=search');
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.match(html, /<h1[^>]*>[^]*creator[^]*<\/h1>/i);
  const states = new Set([...html.matchAll(/href="\/casting\/([a-z-]+)"/g)].map(m => m[1]));
  assert.equal(states.size, 50);
  assert.match(html, /rel="canonical" href="https:\/\/creators\.example\/casting"/);
  assert.match(html, /id="casting-form"/);
  assert.match(html, /name="adult"/);
  assert.match(html, /\/go\/p\/apply_broadcaster/);
  assert.doesNotMatch(html, /<iframe|\/assets\/game\.js|\/api\/cb\/live/);
});

test('all state landing pages work; only developed profiles invite indexing', async () => {
  const hub = await (await fetch(base + '/casting')).text();
  const slugs = [...new Set([...hub.matchAll(/href="\/casting\/([a-z-]+)"/g)].map(m => m[1]))];
  let indexed = 0, withheld = 0;
  const titles = new Set();
  for (const slug of slugs) {
    const res = await fetch(base + '/casting/' + slug);
    assert.equal(res.status, 200, slug);
    const html = await res.text();
    assert.match(html, /class="button small" href="#apply"/);
    assert.match(html, /type="submit" disabled/);
    titles.add(html.match(/<title>(.*?)<\/title>/)[1]);
    assert.match(html, new RegExp('rel="canonical" href="https://creators\\.example/casting/' + slug + '"'));
    if (res.headers.get('x-robots-tag')) {
      withheld++;
      assert.match(html, /content="noindex,follow"/);
    } else {
      indexed++;
      assert.match(html, /Official planning resources/);
    }
  }
  assert.equal(titles.size, 50);
  assert.equal(indexed, 6);
  assert.equal(withheld, 44);
  assert.equal((await fetch(base + '/casting/atlantis')).status, 404);
  assert.equal((await fetch(base + '/casting/constructor')).status, 404);
});

test('Denver campaign offers online inquiries with exact entry attribution and separate partner links', async () => {
  const path = '/casting/colorado/denver';
  const response = await fetch(base + path + '?utm_source=trafficjunky&utm_campaign=denver_creator_casting');
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('x-robots-tag'), 'noindex, follow');
  const html = await response.text();
  assert.match(html, /Denver, Colorado/);
  assert.match(html, /Adults 18\+/);
  assert.match(html, /collecting interest for review/);
  assert.match(html, /does not advertise a scheduled audition/);
  assert.ok(html.includes('data-landing-path="' + path + '"'));
  assert.match(html, /value="colorado" selected/);
  assert.match(html, /data-source="casting_denver"/);
  assert.match(html, /s=casting_denver&amp;c=denver_creator_casting/);
  assert.match(html, /rel="sponsored noopener"/);
  assert.ok(html.includes('rel="canonical" href="https://creators.example' + path + '"'));
  assert.match(html, /content="noindex,follow"/);
  assert.doesNotMatch(html, /<iframe|<video|JobPosting|\/api\/cb\/live/);
  const sitemap = await (await fetch(base + '/sitemap.xml')).text();
  assert.ok(!sitemap.includes(path), 'Campaign variants stay outside the organic sitemap');
  const slash = await fetch(base + path + '/?utm_source=trafficjunky', { redirect: 'manual' });
  assert.equal(slash.status, 301);
  assert.equal(slash.headers.get('location'), path + '?utm_source=trafficjunky');
  assert.equal((await fetch(base + '/casting/colorado/aurora')).status, 404);
});

test('Denver inquiries are discoverable from the casting hub and Colorado guide', async () => {
  for (const path of ['/casting', '/casting/colorado']) {
    const response = await fetch(base + path);
    assert.equal(response.status, 200);
    const html = await response.text();
    assert.match(html, /href="\/casting\/colorado\/denver">Denver casting inquiries/);
    assert.match(html, /send an online inquiry for x3STAR review or explore a separate partner application/);
    assert.match(html, /No application fee or scheduled in-person audition/);
    assert.match(html, /id="casting-form"/);
    assert.match(html, /data-partner/);
  }
  const otherState = await (await fetch(base + '/casting/california')).text();
  assert.doesNotMatch(otherState, /href="\/casting\/colorado\/denver"/);
  const denver = await (await fetch(base + '/casting/colorado/denver')).text();
  assert.match(denver, /For Denver employers/);
  assert.match(denver, /href="\/employers">Start an employer profile/);
  assert.match(denver, /current publication options before you order/);
});

test('journal articles are full HTML with visible metadata matching BlogPosting', async () => {
  const res = await fetch(base + '/blog');
  assert.equal(res.status, 200);
  const html = await res.text();
  const slugs = [...new Set([...html.matchAll(/href="\/blog\/([a-z0-9-]+)"/g)].map(m => m[1]))];
  assert.equal(slugs.length, 58);
  for (const slug of slugs) {
    const page = await fetch(base + '/blog/' + slug + '?utm_source=test');
    assert.equal(page.status, 200, slug);
    const body = await page.text();
    const authored = ARTICLES.find(article => article.slug === slug);
    const displayed = visibleText(body);
    assert.ok(displayed.includes(authored.title), slug + ' visible title');
    for (const section of authored.sections) for (const text of [section.heading, ...section.paragraphs, ...(section.list || [])]) {
      assert.ok(displayed.includes(text.replace(/\s+/g, ' ')), slug + ' visible authored content');
    }
    const schemas = JSON.parse(body.match(/<script type="application\/ld\+json">([^]*?)<\/script>/)[1]);
    const article = schemas.find(s => s['@type'] === 'BlogPosting');
    assert.equal(article.url, 'https://creators.example/blog/' + slug);
    assert.equal(article.author.name, 'x3STAR Editorial');
    assert.ok(body.includes('<time datetime="' + article.datePublished + '">'));
    assert.ok(body.replace(/<[^>]*>/g, ' ').split(/\s+/).length > 400, slug);
    assert.doesNotMatch(body, /JobPosting|<iframe|\/assets\/game\.js/);
    assert.ok(schemas.some(s => s['@type'] === 'BreadcrumbList'));
  }
  assert.equal((await fetch(base + '/blog/not-a-real-article')).status, 404);
  assert.equal((await fetch(base + '/blog/__proto__')).status, 404);
});

test('journal audiences, search and recruitment actions match the reader', async () => {
  const cases = [['creators', 26, '/casting?utm_content=', '/casting#apply'], ['affiliates', 16, '/partners?utm_content=', '/partners#inquire'], ['hiring', 16, '/employers', '/employers']];
  for (const [audience, expected, action, headerAction] of cases) {
    const response = await fetch(base + '/blog?audience=' + audience);
    assert.equal(response.status, 200);
    const body = await response.text();
    const slugs = [...new Set([...body.matchAll(/<h3><a href="\/blog\/([a-z0-9-]+)"/g)].map(match => match[1]))];
    assert.equal(slugs.length, expected, audience);
    assert.ok(body.match(/<header class="top">[\s\S]*?<\/header>/)[0].includes(headerAction), audience + ' header action');
    assert.match(body, /content="noindex,follow"/);
    assert.match(body, /rel="canonical" href="https:\/\/creators\.example\/blog"/);
    const current = slugs.find(slug => !['creator-application-checklist', 'x3star-or-partner-application', 'protect-your-creator-identity', 'starter-streaming-equipment', 'first-month-creator-budget', 'test-your-streaming-schedule', 'secure-your-creator-accounts', 'first-stream-rehearsal'].includes(slug));
    const article = await (await fetch(base + '/blog/' + current)).text();
    assert.ok(article.includes(action), current + ' relevant action');
    assert.ok(article.match(/<header class="top">[\s\S]*?<\/header>/)[0].includes(action), current + ' header action');
  }
  const searched = await (await fetch(base + '/blog?audience=affiliates&q=proposal')).text();
  assert.match(searched, /write-a-publisher-partnership-proposal/);
  const hostile = await (await fetch(base + '/blog?q=' + encodeURIComponent('<script>alert(1)</script>'))).text();
  assert.match(hostile, /No guides match/);
  assert.ok(!hostile.includes('<script>alert(1)</script>'));
  assert.match(hostile, /value="&lt;script&gt;alert\(1\)&lt;\/script&gt;"/);
  for (const query of ['audience=unknown', 'q=one&q=two', 'q[x]=search', 'q=' + 'a'.repeat(101)]) {
    assert.equal((await fetch(base + '/blog?' + query)).status, 400, query);
  }
});

test('sitemap lists canonical indexable pages with maintained content dates', async () => {
  const response = await fetch(base + '/sitemap.xml', { headers: { host: 'untrusted.example' } });
  assert.equal(response.status, 200);
  const xml = await response.text();
  assert.equal((xml.match(/<loc>/g) || []).length, 72);
  assert.match(xml, /<loc>https:\/\/creators\.example\/casting\/colorado<\/loc><lastmod>2026-11-27<\/lastmod>/);
  assert.doesNotMatch(xml, /casting\/alabama|untrusted\.example|utm_|\/go\//);
  const robots = await (await fetch(base + '/robots.txt')).text();
  assert.match(robots, /Sitemap: https:\/\/creators\.example\/sitemap.xml/);
  assert.doesNotMatch(robots, /Disallow: \/casting/);
});

test('permanent topic guides connect each audience to useful reading paths', async () => {
  const { TOPICS } = require('../server/content/journal-topics');
  const counts = { creators: 26, affiliates: 16, hiring: 16 };
  const hub = await (await fetch(base + '/blog')).text();
  assert.match(hub, /<h1>Adult-industry guides/);
  assert.match(hub, /<h2>Explore the guides<\/h2>/);
  for (const topic of TOPICS) {
    const path = '/blog/topics/' + topic.slug;
    assert.ok(hub.includes('href="' + path + '"'));
    const res = await fetch(base + path + '?utm_source=organic');
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.ok(visibleText(html).includes(topic.heading));
    for (const paragraph of topic.intro) assert.ok(visibleText(html).includes(paragraph));
    assert.ok(html.includes('rel="canonical" href="https://creators.example' + path + '"'));
    assert.match(html, /content="index,follow"/);
    const data = JSON.parse(html.match(/<script type="application\/ld\+json">([^]*?)<\/script>/)[1]);
    assert.ok(data.some(item => item['@type'] === 'CollectionPage'));
    const list = data.find(item => item['@type'] === 'ItemList');
    assert.equal(list.itemListElement.length, counts[topic.slug]);
    const expected = ARTICLES.filter(article => (article.audience || 'creators') === topic.slug);
    assert.deepEqual(list.itemListElement.map(item => new URL(item.url).pathname), expected.map(article => '/blog/' + article.slug));
    const chosen = topic.steps.flatMap(step => step.articles);
    assert.equal(new Set(chosen).size, 9);
    for (const slug of chosen) assert.ok(expected.some(article => article.slug === slug), slug);
    for (const article of expected) {
      assert.ok(html.includes('href="/blog/' + article.slug + '"'), article.slug);
      const page = await (await fetch(base + '/blog/' + article.slug)).text();
      assert.ok(page.includes('href="' + path + '"'), article.slug + ' links back to its topic');
    }
    const slash = await fetch(base + path + '/?utm_source=topic', { redirect: 'manual' });
    assert.equal(slash.status, 301);
    assert.equal(slash.headers.get('location'), path + '?utm_source=topic');
  }
  assert.equal((await fetch(base + '/blog/topics/missing')).status, 404);
});

test('every sitemap URL has unique search metadata and a matching canonical in initial HTML', async () => {
  const xml = await (await fetch(base + '/sitemap.xml')).text();
  const urls = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(match => match[1]);
  const titles = new Set(), descriptions = new Set();
  for (const url of urls) {
    const page = await fetch(base + new URL(url).pathname, { redirect: 'manual', headers: { host: 'untrusted.example' } });
    assert.equal(page.status, 200, url);
    const html = await page.text();
    const title = html.match(/<title>([^<]+)<\/title>/)[1];
    const description = html.match(/<meta name="description" content="([^"]+)"/)[1];
    assert.ok(!titles.has(title), url + ' duplicate title');
    assert.ok(!descriptions.has(description), url + ' duplicate description');
    titles.add(title); descriptions.add(description);
    assert.ok(html.includes('rel="canonical" href="' + url + '"'), url);
    assert.match(html, /<h1[ >]/);
    assert.doesNotMatch(html, /<meta name="robots" content="noindex/);
    assert.equal(page.headers.get('x-robots-tag'), null);
    assert.match(html, /name="twitter:title" content="[^"]+"/);
    assert.match(html, /name="twitter:description" content="[^"]+"/);
    assert.doesNotMatch(html, /untrusted\.example/);
  }
  const article = ARTICLES[8];
  const html = await (await fetch(base + '/blog/' + article.slug)).text();
  assert.ok(html.includes('property="article:published_time" content="' + article.published + '"'));
  assert.ok(html.includes('property="article:modified_time" content="' + article.updated + '"'));
});

test('home aliases consolidate attribution and informational guide avoids explicit-only metadata', async () => {
  for (const path of ['/index.html', '/INDEX.HTML']) {
    const response = await fetch(base + path + '?utm_source=search&ref=publisher', { redirect: 'manual' });
    assert.equal(response.status, 301);
    assert.equal(response.headers.get('location'), '/?utm_source=search&ref=publisher');
  }
  const home = await (await fetch(base + '/')).text();
  assert.match(home, /name="rating" content="adult"/);
  assert.match(home, /"@type":"WebSite"/);
  const guide = await (await fetch(base + '/cam-model-guide')).text();
  assert.doesNotMatch(guide, /name="rating"|"@type":"FAQPage"/);
  assert.match(guide, /id="faq"/);
  assert.match(guide, /"@type":"Article"/);
  assert.doesNotMatch(guide, /Creator guide · updated/);
});

test('reusable SEO gate checks the running site and rejects a broken canonical', async () => {
  const { checkSeo } = require('../scripts/check-seo');
  const report = await checkSeo(base);
  assert.equal(report.pagesChecked, 72);
  assert.equal(report.articlesChecked, 58);
  assert.equal(report.topicGuidesChecked, 3);
  assert.equal(report.canonicalOrigin, 'https://creators.example');
  const http = require('node:http');
  let canonical = 'https://example.test/', requested = '';
  const broken = http.createServer((req, res) => {
    if (req.url === '/sitemap.xml') { res.end('<urlset><url><loc>' + canonical + '</loc></url></urlset>'); return; }
    requested = req.url;
    res.setHeader('Content-Type', 'text/html');
    res.end('<html><head><title>A guide</title><meta name="description" content="A useful guide"><link rel="canonical" href="https://wrong.test/"></head><body><h1>A guide</h1></body></html>');
  });
  await new Promise(resolve => broken.listen(0, '127.0.0.1', resolve));
  try {
    const target = 'http://127.0.0.1:' + broken.address().port;
    await assert.rejects(checkSeo(target), /canonical mismatch/);
    canonical = 'https://example.test//127.0.0.1:1/escaped';
    await assert.rejects(checkSeo(target), /canonical mismatch/);
    assert.equal(requested, '//127.0.0.1:1/escaped', 'Protocol-relative paths must stay on the test server');
    canonical = 'ftp://example.test/guide';
    await assert.rejects(checkSeo(target), /must use HTTP/);
  }
  finally { await new Promise(resolve => broken.close(resolve)); }
  await assert.rejects(checkSeo(base + '/blog'), /plain HTTP/);
});

test('duplicate trailing slashes redirect permanently and preserve attribution', async () => {
  for (const url of ['/casting/', '/casting/colorado/', '/blog/', '/blog/creator-application-checklist/']) {
    const response = await fetch(base + url + '?utm_source=search', { redirect: 'manual' });
    assert.equal(response.status, 301, url);
    assert.equal(response.headers.get('location'), url.slice(0, -1) + '?utm_source=search');
  }
});

test('paused partners disappear from the funnel and outbound links keep attribution', async () => {
  const login = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'editorial-admin@example.test', password: 'editorial-test-only-123' }) });
  assert.equal(login.status, 200);
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const before = await (await fetch(base + '/casting/colorado?utm_campaign=creator_launch')).text();
  assert.match(before, /rel="sponsored noopener"/);
  assert.match(before, /s=casting_colorado&amp;c=creator_launch/);
  const redirect = await fetch(base + '/go/p/apply_broadcaster?s=casting_colorado&c=creator_launch', { redirect: 'manual' });
  assert.equal(redirect.status, 302);
  const dest = new URL(redirect.headers.get('location'));
  assert.equal(dest.hostname, 'chaturbate.com');
  assert.equal(dest.searchParams.get('track'), 'casting_colorado-creator_launch_apply_br');
  const traffic = await (await fetch(base + '/api/admin/traffic', { headers: { cookie } })).json();
  assert.equal(traffic.total, 1);
  assert.equal(traffic.byCampaign[0].source, 'casting_colorado');
  const pause = await fetch(base + '/api/admin/affiliates/CB', { method: 'PUT', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify({ status: 'paused' }) });
  assert.equal(pause.status, 200);
  const after = await (await fetch(base + '/casting/colorado')).text();
  assert.doesNotMatch(after, /data-partner|\/go\/p\/apply_broadcaster/);
});

test('publisher readers have a dedicated private inquiry path into the existing review queue', async () => {
  const response = await fetch(base + '/partners');
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /data-kind="agent"/);
  assert.match(html, /name="audience"/);
  assert.match(html, /name="website"/);
  assert.match(html, /name="adult"/);
  assert.match(html, /type="submit" disabled/);
  assert.match(html, /rel="canonical" href="https:\/\/creators\.example\/partners"/);
  assert.doesNotMatch(html, /<iframe|<video|\/assets\/game\.js/);
  const submitted = await fetch(base + '/api/apply', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind: 'agent', stage: 'Example Publisher', email: 'publisher@example.test', adult: true, hours: 0, note: 'Publisher/referral inquiry\nWebsite: https://publisher.example\nAudience: Adult creator professionals\nProposal: Original equipment guides.', campaign: { utm_source: 'search', utm_content: 'write-a-publisher-partnership-proposal' } }) });
  assert.equal(submitted.status, 201);
  assert.deepEqual(await submitted.json(), { ok: true });
  const login = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'editorial-admin@example.test', password: 'editorial-test-only-123' }) });
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const queue = await (await fetch(base + '/api/admin/applications', { headers: { cookie } })).json();
  const inquiry = queue.rows.find(row => row.email === 'publisher@example.test');
  assert.equal(inquiry.kind, 'agent');
  assert.equal(inquiry.status, 'pending');
  assert.match(inquiry.data.note, /Publisher\/referral inquiry/);
  assert.equal(inquiry.data.campaign.utm_content, 'write-a-publisher-partnership-proposal');
  assert.ok(!html.includes('publisher@example.test'), 'private inquiry does not become page content');
  assert.equal((await fetch(base + '/api/admin/applications')).status, 401);
});

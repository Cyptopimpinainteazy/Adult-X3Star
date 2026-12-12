# x3star.live growth plan

How the multi-channel traffic plan maps onto x3star.live: what the site already does, what the Growth release adds, what had to change because x3STAR is an adult platform, and what stays a manual job. Channel policies were rechecked on **2026-12-10**. They change, so check them again before you build a routine around one.

**Status key:** ✅ already shipped · 🆕 added in the Growth release · 🔁 adapted for an adult business · ✋ manual work (the site supports it, a person does it) · ⛔ not a fit

## What the Growth release adds

| Feature | Where | What it does |
|---|---|---|
| Email capture | Signup box on every journal article, topic guide, the journal index and casting pages | Two lists: **creators** (creator journal + Creator Launch Kit) and **industry** (publishers, affiliates, hiring teams). Records the consent wording, consent time, signup page and UTM tags. 18+ confirmation, honeypot, rate limit. |
| Lead magnet | `/kit/creator-launch` | A printable checklist of 28 items in 7 sections, each linked to the full guide. Ticks are remembered in the browser. `noindex`, kept out of the sitemap. |
| Unsubscribe | `/unsubscribe?t=…` | One-click opt-out per list. The link survives CSV export, so it works from any email service. The public form never re-activates an address that opted out, so nobody can undo someone else's unsubscribe. |
| Social card | Every public page except the `/employers` app shell | 1200×630 non-explicit branded `og:image` + `summary_large_image`, so links on X, Reddit, Telegram and Discord preview as a card. |
| Share bar | Every journal article | X, Reddit, Telegram, copy link, native share. Each carries its own `utm_source` + `utm_medium=share` so shares show up in **Admin → Page views → Campaigns**. |
| Content refresh | Admin → Growth → Content refresh | Ranks all articles: *refresh due* (180+ days since update), *soon* (90+), *fresh*, then by human views in the last 90 days. Pages with zero views are counted separately. |
| Distribution log | Admin → Growth → Distribution | Log each post (channel, promoted page, post URL, UTM tags). Shows posts per week against a weekly target (default 5) and the page views each post brought back. |
| Repurposing kit | Admin → Growth → Repurpose | For any article: an X post sized to 280 characters, an X thread, a Reddit/forum post with a disclosure line, Telegram, Discord and newsletter copy, all with tagged links. Plus a UTM builder for any page. |
| Subscriber admin | Admin → Growth → Subscribers | Counts per list, signups per day, by page and by campaign, the latest rows, CSV export (audited) and erasure. |

| Share rewards | App → Earn, journal share bar, Admin → Growth → Share rewards | Every account's link (`/?ref=CODE`) pays when people **actually arrive**, never for the tap. **Fans** earn diamonds: 2 per new visitor (10/day), 25 per sign-up (5/day), and 10% of the referred fan's first pack (max 500) if they buy within 30 days. **Creators** earn beans only on that first real purchase: 10% of the USD at the bean rate (max 1,250 beans ≈ $10). Agents and admins are tracked, not paid. Signed-in readers' journal shares carry their link automatically. |

**Share-reward safeguards:** each visitor, account and first purchase counts once per referrer (unique indexes); crawlers, error pages and non-page requests never count; a visit or sign-up from any device the referrer has used while signed in is recorded as `blocked_self`, and that account's purchase never pays either; daily caps; test-mode orders never pay; every outcome (paid, capped, blocked_self, tracked, no_wallet) is in the `referral_rewards` ledger and the admin tab. All amounts are in **Admin → Economy → Advanced overrides** under the `referrals` key (`enabled: false` switches payments off while still counting). Not handled yet: a refunded first purchase does not claw back its reward, so watch the admin tab for referrers whose referred buyers refund.

Nothing here sends email or loads a third-party script. Attribution reuses the server-side page-view counter: no cookies, crawlers excluded.

## The plan, item by item

### Search engine optimization

| Plan item | Status | On x3star.live |
|---|---|---|
| Long-tail keyword per page | ✅ ✋ | 65 journal articles, 3 topic hubs, 50 state pages (6 indexed). `npm run check:seo` fails on duplicate titles or descriptions. Choosing new topics is manual: start from Search Console's query report once it has data. |
| On-page basics | ✅ | Unique titles and descriptions, one H1, clean slugs, a single canonical per page, all in the first HTML response. |
| Content depth / E-E-A-T | ✅ 🔁 | Organization byline, visible published and updated dates, a sources section. No invented experts or testimonials (see `docs/SEO_RESEARCH.md`). |
| Technical SEO | ✅ | Sitemap of canonical, indexable pages with real `lastmod` dates; `noindex,follow` on thin pages; `robots.txt` that still lets crawlers read noindex. Caddy serves zstd/gzip. Editorial pages are server-rendered HTML with one small deferred script. |
| Internal linking | ✅ | Related reading, topic-hub reading paths, breadcrumbs, article → casting CTAs. |
| Schema | ✅ | `BlogPosting`, `BreadcrumbList`, `CollectionPage`/`ItemList`, `WebSite`. FAQ rich results are gone from Google (May 2026) and `JobPosting` doesn't fit casting pages. Both are covered in `SEO_RESEARCH.md`. |
| Explicit/non-explicit separation | ✅ 🔁 | Informational pages carry no explicit media, embeds or adult rating. This matters more than any other item: Google's explicit-content classification can apply to a whole site. |

### Content strategy

| Plan item | Status | On x3star.live |
|---|---|---|
| Cornerstone guides | ✅ | `/cam-model-guide` and the three `/blog/topics/*` hubs. |
| How-to content | ✅ | Most journal articles are step-by-step guides. |
| Cluster/hub model | ✅ | Topic hubs link every article in their audience; articles link back through breadcrumbs. |
| Repurpose | 🆕 | Admin → Growth → Repurpose. |
| Refresh schedule | 🆕 ✋ | Admin → Growth → Content refresh. Change an article's `updated` date in `server/content/*` only when its content actually changed. |

### Social media (organic) 🔁

The plan's platform suggestions (LinkedIn, Instagram, TikTok) assume a mainstream business. For x3STAR:

- **X — primary channel.** X lets you post consensually produced adult content if it is labeled and kept out of highly visible places such as profile photos and headers ([X adult content policy](https://help.x.com/en/rules-and-policies/media-policy)). The same policy lists *promoting or soliciting sexual services* as not allowed. Post the journal and casting content (creator careers, industry, hiring), keep the profile and header images safe for work, and use the share and repurpose links.
- **Reddit — community by community.** Adult content belongs only in communities marked NSFW, and every subreddit sets its own self-promotion rules. Reddit's own guidance is to be "a redditor with a website", not "a website with a reddit account". Read each sidebar and post in promo threads where they exist. The repurposed Reddit post ends with a disclosure line; keep it.
- **Telegram / Discord — owned community.** A Telegram channel for journal and casting updates works as a second owned audience next to email. The kit outputs HTML-mode Telegram copy.
- **LinkedIn — industry hiring only.** LinkedIn treats sexually suggestive content and nudity as violations ([LinkedIn content violations](https://about.linkedin.com/transparency/community-report/content-violations)). The `/jobs` and `/employers` pages are the only fit, worded strictly professionally.
- **Instagram, Facebook, TikTok — ⛔ for promotion.** Meta restricts posts that link to adult websites or contain their logos or usernames ([Meta: adult sexual solicitation](https://transparency.meta.com/policies/community-standards/sexual-solicitation)). Don't build the funnel on them.

### Community & Q&A sites

| Plan item | Status | On x3star.live |
|---|---|---|
| Reddit | 🔁 ✋ | See above. Log every post under Distribution. |
| Quora / Stack Exchange | ⛔ | Not the audience, and adult-adjacent answers risk moderation. If you answer creator-career questions anywhere, answer them fully on-platform and link only where the rules allow. |
| Niche forums, Discord/Slack | ✋ | Creator and webmaster communities. Contribute first; drop links only where they're allowed. |
| HARO / expert roundups | 🔁 ✋ | Adult-industry trade press (for example XBIZ and AVN) and creator-economy writers fit better than general journalism request services. The journal's guides are the "expert" asset to pitch. |

### Email (owned audience)

| Plan item | Status | On x3star.live |
|---|---|---|
| Lead magnets | 🆕 | Creator Launch Kit. Next candidates: an industry-list magnet (affiliate disclosure checklist, or a hiring-brief template). |
| Drip/newsletter | 🆕 ✋ | Capture and export are built; sending is not. **Choose the email service carefully:** Mailchimp's acceptable-use policy prohibits pornography and sexually explicit content and gives adult entertainment closer review ([Mailchimp AUP](https://mailchimp.com/legal/acceptable_use/)), and many mainstream services follow similar rules. Pick a provider whose terms permit an adult business, keep the emails themselves non-explicit, and import the CSV. Each row carries consent time, consent wording and a working unsubscribe link, and is marked `email_confirmed = no`: the site can't prove who owns an address, so **send the service's confirmation (double opt-in) email before any regular send.** Unsubscribes in the provider must be mirrored here (and the reverse) until a webhook sync exists. |
| Re-engagement | ✋ | Segment by signup date in the provider. The CSV includes `consented_at_utc` and the signup page. |

### Free distribution & partnerships

| Plan item | Status | On x3star.live |
|---|---|---|
| Guest blogging | 🔁 ✋ | Adult-industry, webmaster and creator-economy blogs. `/partners` already takes publisher inquiries. |
| Cross-promotions | 🔁 ✋ | Creator collabs, newsletter swaps with adult-industry publishers, affiliate partners' blogs. |
| Directories & listings | 🔁 ✋ | Adult site and cam directories, review sites and webmaster boards. ⛔ Google Business Profile: x3STAR has no public premises, and the casting pages state there are no local offices or in-person auditions. A profile would contradict that. |

### Multimedia & video

| Plan item | Status | On x3star.live |
|---|---|---|
| YouTube / short-form | 🔁 ✋ | Only non-explicit creator-career explainers (setup, privacy, equipment), linked to journal articles. Adult promotion breaks mainstream video platforms' rules. |
| Podcasts | ✋ | Guest spots on adult-industry and creator-economy podcasts; use a UTM link (Repurpose → UTM builder) in show notes. |

### Link building (white-hat)

| Plan item | Status | On x3star.live |
|---|---|---|
| Resource / broken-link outreach | ✋ | Creator-safety and sex-worker-rights resource pages are the natural targets for the privacy and security guides. |
| Original data | ✋ | Only with consent: an opt-in applicant survey, or anonymized aggregate figures from the site. Never publish anything that could identify a creator. |
| Skyscraper | ✋ | Use Content refresh to find the guides worth improving first. |

### UX & conversion

| Plan item | Status | On x3star.live |
|---|---|---|
| Fast, readable pages | ✅ | Server-rendered, no framework on editorial pages, compressed by Caddy. |
| Share hooks / social previews | 🆕 | Share bar + social card. |
| Low-friction conversion | ✅ 🆕 | One-form application; one-step signup with the kit delivered immediately. |

### Analytics, testing & growth loops

| Plan item | Status | On x3star.live |
|---|---|---|
| Channel tracking | ✅ 🆕 | Server-side page views with `utm_*` (Admin → Page views), affiliate click tracking (Admin → Traffic), and now per-post attribution and signups by campaign (Admin → Growth). GA4 is deliberately not added: no tracking script, no cookies, no consent banner. |
| A/B tests | ✋ | Not built. At launch traffic, a headline test would take weeks to say anything. Revisit when a page reliably gets a few hundred human views a week. Keep every variant visible to crawlers to avoid cloaking. |
| Retention loops | ✅ 🆕 | The fan app already has streaks, missions, fan clubs and families. The email lists add the off-site loop. |

## First 90 days on x3star.live

1. **Week 1 · Audit and verify.** Deploy. Verify the domain in Google Search Console and Bing Webmaster Tools (drop the verification file into `data/site-files/`). Submit `/sitemap.xml`. Run `npm run check:seo -- https://www.x3star.live`. Choose an email service whose terms permit adult businesses.
2. **Weeks 1–12 · Publish.** Add 1–2 guides a week where Search Console shows impressions without matching pages. Refresh anything Content refresh marks *due*.
3. **Weeks 1–12 · Distribute.** Five logged posts a week (the default target): X posts and threads from Repurpose, plus Reddit only where the community allows it. Log every post.
4. **Weeks 2–12 · Capture.** Send the creators list a short email every two weeks: one new or refreshed guide, one casting call to action. Start the industry list once 50 or more people have signed up.
5. **Every Monday · Measure.** In Admin → Growth: distribution by channel and posts against the target. In Page views: top pages and campaigns. In Subscribers: signups by page. In Traffic: partner clicks. Move effort to whichever channel brings visitors who apply or subscribe. Raw visits are not the measure.

**Expected timeline:** social, community posts and email can bring visits in the first weeks. Search traffic takes months and depends on indexing, which no part of this code can guarantee.

## Operations

- **Data:** `subscribers` and `distribution_posts` live in the main SQLite database (`DATA_DIR`). Back it up with everything else.
- **Erasure requests:** Admin → Growth → Subscribers → *Erase* deletes the row and its consent record. The audit log keeps only a masked address. For an ordinary opt-out, use the unsubscribe link instead: it keeps the record that the person opted out.
- **Privacy notice:** update the site's privacy text to describe the email lists (what is stored, why, and how to unsubscribe) before you send anything.

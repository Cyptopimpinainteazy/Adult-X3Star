# Adult-X3star

**x3STAR** is a gamified adult live-cam platform: a dark, luxury fan app, a creator coin exchange, creator stores, and a Bigo-style economy (diamonds, gifts, levels, VIP, PK battles, mystery boxes, families), plus a **Creator Studio** and an **Admin dashboard**. It all runs on one Node server with SQLite. There is no build step and no frontend framework.

> 18+ only. All performers must complete ID and age verification before streaming. Read [Compliance](#compliance-before-launch) before going live.

## What's in the box

**Fan app** (`/`)
- Live floor with hover-preview profile cards, a per-creator coin with sparkline, and a unified multi-site chat
- **Gamification:** cinematic intro splash → 7-day check-in streak → watch-time chests on a floating timer → level-ups (1–99) with full-screen celebrations
- **Gifts:** 14 gifts from 💎1 to 💎19,999, ×1/×10/×66/×99/×520/×1314 quick quantities, **combo** button, floating / burst / banner / full-screen effects, room-wide marquees for big gifts
- **PK battles** between live creators (server-run rounds, live score bar, MVPs, WIN stamp, cooldown timer), with a **×2 final rush** in the last 30 seconds, creator **win streaks**, bonus XP for everyone who backed the winner and a 24 h **PK MVP** badge for the winning side's top backer
- **Daily missions + Heat:** a task center on Rewards (check in, watch, gift, chat, gift during a PK, fan check-in). Claimed missions add Heat, and Heat opens a 5-chest ladder with a free Velvet Box at the top. Progress only comes from actions the server sees
- **Fan clubs:** join a creator's club (99 💎, paid to her as beans). Members wear her ♥ ticker chip with their fan level (1–20) in her chat, earn intimacy from gifts, a daily fan check-in, watching and chatting, and are ranked on her profile
- **Hourly ranking race:** creators race on diamonds gifted this hour (real gifts only). A strip on the live stage shows her rank and the diamonds to the next spot, and last hour's #1 wears a crown
- **Rewards center:** diamond store (2× first top-up, rotating flash pack with countdown), **VIP** tiers with 40% renewals and daily rebates, **mystery boxes** with published odds and pity, **cosmetics shop** (view/camera filters, avatar frames, chat bubbles, entrance effects, name colours, badges), weekly event, level road
- Entrance banners, VIP/level badges and cosmetics in chat; a filter selector on the live stage; guest queue
- **Families** (fan clans) with weekly war points and ×1.5 war hours
- **24h Stories** rail and a vertical **Clips** feed with in-feed gifting and sponsored slots
- Creator pages with gallery, store, top gifters, tip menu, schedule and "Also live on" affiliate links
- Everything from the original build: exchange terminal, leaderboards, creator stores and cart, private-show booking, blog and member lounge, rewarded ads, campaign tracking, legal page templates

**Creator Studio** (`/studio`)
- Analytics: beans (14-day), when fans gift (by hour), top fans, best gifts, host-tier progress
- Profile editor: name, ticker, niche, tags, bio, colours, tip menu, goal, weekly schedule, other-site usernames
- **Uploads:** avatar, cover, gallery, 24h stories and product images, with drag-and-drop, progress bars and moderation status
- Store manager with product images and "pin to live stage"
- Earnings: payouts (minimum + weekly cap, gated on KYC) and beans → diamonds conversion
- Go-live toggle (KYC-gated) and **camera preview with owned filters**
- Agency view for agents (hosts, commission, payouts)

**Admin** (`/admin`)
- Overview: KPIs, queues, 14-day signups / gifts / revenue, top creators and gifters
- Applications (approval creates the account and shows a one-time temporary password), users (role, ban, grant diamonds/items), creators (status, KYC, live, featured, viewer baseline, "open their Studio")
- **Content moderation** queue: nothing a creator uploads is public until approved
- **Partners**: your Chaturbate affiliate links (program, campaign code, your room, every placement on the site with its live URL and click count)
- Payouts, reports, affiliate **traffic** analytics, the full **economy editor** (quick fields, affiliate URL templates, JSON overrides with validation), ledger, audit log

## Quick start

Requires **Node.js 22.13+**, which ships `node:sqlite`.

```bash
git clone https://github.com/Cyptopimpinainteazy/Adult-X3star.git
cd Adult-X3star
cp .env.example .env        # set ADMIN_EMAIL / ADMIN_PASSWORD
npm install
npm start                   # http://localhost:8080
```

On first start the server creates the admin account. With `SEED_DEMO=1` it also seeds 16 demo creators, demo fans with 14 days of gift history, three families and an agent, and prints the demo logins once:

| Role | Login |
|---|---|
| Admin | `ADMIN_EMAIL` / `ADMIN_PASSWORD` |
| Fan (5,000 💎) | `fan@demo.x3star.local` |
| Creator | `luna@demo.x3star.local` (also `raven@`, `sable@`, …) |
| Agent | `agent@demo.x3star.local` |

The demo password is `DEMO_PASSWORD`, or a random one printed in the console. Every demo row is flagged `demo=1`.

```bash
npm test                    # economy, affiliate, casting/editorial and end-to-end API tests
npm run dev                 # restart on file changes
npm run build:standalone    # dist/x3star-standalone.html — fan app as one offline file
```

## Architecture

```
shared/economy.js     Rules engine (UMD): diamonds, XP, VIP, daily, chests, gifts, boxes, purchases,
                      events, host tiers, agency, family wars. Server = authoritative, browser = offline mode.
server/
  index.js            Express app, security headers + CSP, same-origin guard, boot-data injection, /go links
  db.js               SQLite schema (users, sessions, creators, uploads, products, gifts, orders, payouts,
                      families, applications, reports, clicks, audit, settings)
  auth.js             scrypt passwords, opaque session tokens, role guards, rate limiting
  services.js         Economy config (defaults + admin overrides), per-user state transactions, mapping
  uploads.js          multer storage, type allow-list, magic-byte check, moderated serving
  ws.js               Realtime hub: chat, gifts, entrances, PK rounds, optional demo traffic
  routes/             public · econ · studio · social (families, PK, agency) · admin
  seed.js             First-run admin + demo data
public/
  index.html          Fan app (core UI)        assets/game.js + game.css   Gamification layer
  studio.html         Creator Studio           assets/studio.js
  admin.html          Admin dashboard          assets/admin.js
  assets/api.js       Fetch client             assets/dash.js + dash.css   Dashboard helpers
docs/ECONOMY.md       Every number and loop    docs/API.md                 Endpoints + WS protocol
```

The server injects `window.X3STAR_BOOT` (live creators, the signed-in user, economy config) into the fan app. Without it, as in the standalone file or a static host, the app runs in **local mode**: the same rules engine, with state in `localStorage` and simulated chat and PK traffic.

## Configuration

See [`.env.example`](.env.example). The important ones:

| Variable | Default | |
|---|---|---|
| `PAYMENTS_MODE` | production: `disabled`; development: `test` | `test` credits diamond purchases instantly and flags orders `test=1`. `disabled` blocks purchases. |
| `AUTO_APPROVE_UPLOADS` | `0` | Keep at 0 so every upload goes through moderation |
| `DEMO_TRAFFIC` | production: `0`; development: `1` | Simulated chat, gifts and entrances for development. |
| `SEED_DEMO` | production: `0`; development: `1` | Seed demo data into an empty database |
| `COOKIE_SECURE`, `TRUST_PROXY` | prod: on | Set behind a TLS-terminating proxy |
| `DATA_DIR` | `./data` | SQLite database + uploads. **Back this up.** |
| `WS_ALLOWED_ORIGINS` | empty | Additional exact browser origins for WebSocket connections on `/ws`; comma-separated, at most eight origins and 2048 characters. |
| `PAGEVIEW_RETENTION_DAYS` | `400` | Days of page-view history kept for **Admin → Page views** (minimum 30); older rows are pruned daily |

### Page views

Every page the server sends (home, `/casting`, `/jobs`, `/network`, `/blog`, the guide and so on) is counted on the server once the response finishes, and shown in **Admin → Page views**: views and unique visitors per day, top pages (click one for its own numbers), where visitors come from, devices, campaign tags (`utm_campaign` / `utm_source`, or `c` / `s`) and the latest visits. There is no tracking script and no cookie. A visitor is a salted hash of IP + user agent (`CLICK_SALT`), so raw IPs are never stored. Crawlers are counted separately and kept out of the visitor numbers, as are signed-in admins, assets, API calls, redirects, errors and the Admin/Studio dashboards. Country appears only when the site is behind Cloudflare (`CF-IPCountry`). Run with `TRUST_PROXY=1` behind Caddy/nginx or every visitor shares the proxy's IP.

All economy values (prices, odds, rewards, payout rates, affiliate links) are edited live in **Admin → Economy**.

WebSocket browser connections accept `SITE_URL` when configured; otherwise they use the request's existing same-origin check. To serve an explicitly trusted alias while keeping canonical URLs unchanged, set `WS_ALLOWED_ORIGINS=https://casting.x3star.net` alongside the intended `SITE_URL`. Entries must be plain HTTP(S) origins without wildcards, credentials, paths, query strings or fragments. Scheme and port are part of the match. Invalid or oversized configuration stops startup. This setting only extends the WebSocket origin allowlist; API origin checks and session authorization remain in force.

### Growth: email list, content refresh, distribution (Admin → Growth)

Journal articles, topic guides, the journal index and casting pages carry an email signup with recorded, 18+ consent. After signup, the **creators** list links to the printable **Creator Launch Kit** (`/kit/creator-launch`); the **industry** list covers publishers, affiliates and hiring teams. Every row has a working `/unsubscribe?t=…` link. Nothing is emailed from this server: **Admin → Growth → Subscribers** exports a CSV (consent time and wording, signup page, UTM tags, unsubscribe URL) to import into an email service whose terms permit adult businesses. Rows are unconfirmed: run the service's double opt-in before regular sends. An address that unsubscribed is never re-activated from the public form.

Articles also get a share bar (X, Reddit, Telegram, copy, native share, each UTM-tagged) and every public page a non-explicit 1200×630 social card. In Admin → Growth, **Content refresh** ranks articles by age and recent human views, **Distribution** logs where you posted and attributes the visits each post brought back, and **Repurpose** turns any article into tagged X, Reddit, Telegram, Discord and newsletter copy. **Share rewards:** every account has a referral link. Fans earn diamonds when new visitors arrive, sign up and make a first purchase through it; creators earn beans only on a referred fan's first real purchase. Duplicates, crawlers and self-referrals are blocked; visit and sign-up rewards have daily caps, and each first-purchase reward is capped and paid once per referred buyer. The amounts live in Admin → Economy → Advanced overrides under `referrals`. The full channel-by-channel plan, adapted for an adult platform, is in [`docs/GROWTH_PLAN.md`](docs/GROWTH_PLAN.md).

### Site verification files

Affiliate networks and search consoles often ask you to upload a file (e.g. `commission-factory-<token>.html`) so it's reachable at `https://www.x3star.live/<file>`. Put it in `data/site-files/` on the server (`~/x3star/data/site-files/` with the setup script); it's served at the site root right away, survives updates (it lives with your data, not in git), and never shadows the app's own pages. Allowed: plain file names ending in .html, .htm, .txt, .xml or .json.

### Talent network

`/network` connects talent discovery, profile opportunities, company listings and the paid jobs directory. It uses the existing records; it does not import competitor ads or invent member activity. The existing live app stays at `/`.

- `/talent`: search approved creators by name/skills, optional public state and whether they have current hiring or available-work posts. `/talent/<id>` is their text-only public metadata profile with links to their existing board and live-app profile.
- `/opportunities`: browse free star-profile posts, including hiring, availability and the collaboration category. Follow a result to the existing private board-inquiry flow. These posts do not buy placement in the paid employer directory.
- `/companies`: browse employer identities that currently have approved paid openings. `/companies/<id>` uses the reviewed listing's company identity and listing location; unreviewed company profile edits are not promoted. Test ads stay labeled.
- **Studio → Profile**: creators may share a broad public city/region and U.S. state, or leave both blank. These are self-declared profile fields, not location verification. Existing creators default to blank; no private application, billing or network location is reused.

All pages serve readable HTML without JavaScript and use local styles. Talent cards use circular approved profile photos with an initials fallback; room previews are loaded only after interaction and the existing 18+ session confirmation. Only one room preview runs at a time and is removed when the card/page is left. Current partner room feeds are matched to the creator’s own saved handle; clips and demo loops are never presented as live. CB requests a muted preview; BC requires an explicit Play action because silent iframe playback is unverified. Native x3STAR livestream transport is not connected. Demos are labeled. Banned owners, unavailable creators, expired/closed profile posts and ineligible employer ads disappear from these discovery surfaces. Dynamic directories use `noindex,follow`; demo/test-only profiles stay noindex. The reference informs navigation and discovery, not verification or earnings claims. Existing private inquiries are reused; full direct messaging, follows and reviews are not added here.

Focused network verification: `node --test test/network.test.js test/network-pages.test.js`. These tests use real temporary SQLite and HTTP; actual browser layout and keyboard interaction still require a working browser host.

### Paid employer jobs directory

`/jobs` is the sitewide employer directory: search by role/company, category, U.S. state and remote/hybrid/on-site arrangement. `/jobs/<id>` serves a full opening with a free private inquiry action. Applicants are not charged. The existing free per-star boards remain independent of paid directory placement.

Employers use `/employers` with an existing x3STAR account or a new account. They do not need a creator profile. The workflow is company profile → draft opening → content review → server-priced invoice → confirmed receipt → publication. Listing edits return the content to review and do not pause or restart an already-running paid period. Company identity is copied into the reviewed listing, so a later profile edit cannot silently replace a published employer name.

**Admin → Employer directory** controls future pricing, review, employer suspension, invoice receipts and off-platform full-refund records. The initial local test setting is **$49 USD for 30 days**, editable in Admin. Each invoice preserves its quoted integer-cent price, currency, duration and payment instructions. Price changes affect new invoices. Review approval is bound to the content snapshot displayed to Admin; stale approvals are rejected.

Employer billing uses its own orders and ledger, separate from diamond purchases:

| `JOB_BILLING_MODE` | Behavior |
| --- | --- |
| `disabled` (default) | Employers can prepare/review drafts; no new paid invoice flow |
| `test` | Development simulation only; explicit test receipt, no money charged, test ads labeled and excluded from live revenue/production publication |
| `manual` | Employer follows Admin-configured invoice instructions; Admin records an actual off-platform receipt with matching amount/currency and a unique reference |

Manual mode requires invoice instructions configured in Admin. Pausing **new orders** does not prevent reconciliation of existing receipts. Unpaid invoices can be cancelled by the owner. Recording an off-platform full refund removes that invoice’s entitlement and does **not** transfer money. Duplicate confirmations cannot extend an ad, and a receipt reference cannot pay multiple invoices. Publication requires approved content, a paid unrefunded entitlement, active employer/nonbanned owner, and an unexpired display period. Test receipts cannot become real manual invoices; switching modes requires a new real invoice. No fake provider-success endpoint or live card checkout is supplied.

**Live card processing remains unconnected.** It requires an approved merchant account for this business and the chosen provider's actual credentials/verified notification integration. See [primary-source payment/directory research](docs/EMPLOYER_DIRECTORY_RESEARCH.md). Manual receipts are Admin attestations, not automatic processor verification. This feature does not send employer/candidate emails or make hiring decisions.

The directory/detail pages are non-graphic HTML without live media. Filter variants, empty directories and test ads use `noindex`; real public openings have canonical URLs. No `JobPosting` markup or Google Jobs inclusion is claimed. New tables and migrations preserve existing users, roles, star boards and diamond orders.

```bash
node --test test/employer-directory.test.js test/directory-pages.test.js test/jobs-client.test.js
```

### Per-star jobs and available work

Every approved star has a board on their full profile (`/#member-luna`, for example), a Jobs tab in their profile dialog, and a shareable page at `/stars/luna/jobs`. Boards remain available when the star is offline. No sample openings are published automatically.

In **Creator Studio → Jobs & available work**, the star can:

- Post **Hiring / collaborations** openings or **Available for work** offers.
- Describe scope, category, remote/hybrid/on-site arrangement, broad location and compensation terms.
- Save drafts, publish, edit, close and archive listings; set an expiry up to 180 days away (30 days by default).
- Review private inquiries and mark them new, reviewing or closed. Account name, contact email, message and optional portfolio link are visible only to the listing owner and authorized Admin.

Only open, unexpired listings from approved, active owners appear publicly. There is a 20-listing limit per star excluding archived posts; each listing accepts up to 100 inquiries. Signed-in users can send one inquiry per listing and cannot inquire about their own post. A confirmed receipt means the inquiry was stored in Studio; it does not send an email, collect money, accept an applicant or confirm a booking. Archived records retain their inquiry history; Studio lists up to 100 records with nonarchived posts first.

Admin can manage a star’s board using `/studio?as=luna#jobs`, matching the existing owner-selection convention. Every mutation and inbox request is checked against that selected creator on the server. New private job responses use `Cache-Control: no-store`.

The shareable board is readable server-rendered HTML without profile media. It currently uses `noindex,follow`, stays outside the editorial sitemap, and does not claim to be a verified job vacancy through structured data. Standalone previews explain that published boards/private inquiries need the connected server. SQLite initialization adds the jobs/inquiries tables without replacing existing data.

```bash
node --test test/jobs.test.js test/star-jobs-pages.test.js
```

### Online casting and public creator journal

- `/casting` is the online recruiting hub, with an application form and links to all **50 US state pages** (`/casting/colorado`, for example).
- Applicants choose **x3STAR review** or a clearly labeled **independent partner application**. The x3STAR form uses the existing Admin → Applications queue. Partner choices come from active placements in the `apply` slot, respect paused/disabled settings, disclose the referral relationship, and use the existing tracked `/go/` redirects. An outbound click is not a confirmed partner registration.
- The form saves the applicant's selected state separately from the casting entry page. It retains bounded session campaign attribution across the public journal and casting pages. The Admin application card shows State, Entry page and campaign fields. No IDs, photos or payment information are requested by this form; review and later verification remain separate.
- `/blog` and `/blog/<slug>` publish **58 full guides**: the original eight plus **50 new industry posts** (18 for creators/models, 16 for affiliates/publishers and 16 for recruiters/employers). The new collection contains 34,579 original body words. Full article HTML, bylines, dates, sources where relevant, related reading and audience-specific next steps are available without JavaScript. Browse by `?audience=creators`, `?audience=affiliates` or `?audience=hiring`, or use the journal search. Filtered variants are noindex with the journal canonical.
- `/blog/topics/creators`, `/blog/topics/affiliates` and `/blog/topics/hiring` provide permanent, indexable reading paths with distinct introductions, curated stages and complete audience collections. Article breadcrumbs link back to the appropriate topic; arbitrary journal searches remain noindex.
- Casting and editorial pages load their own local CSS/JavaScript and do not automatically load the live-room app, partner media or external fonts.

`/partners` provides a publisher/referral inquiry form. It reuses the existing agent application review queue and preserves article campaign attribution. A confirmed receipt records a pending inquiry; it does not create a publisher account, establish a contract, activate commissions or send email. Creator, publisher and employer article calls to action lead to their respective existing workflows. The original eight article records and URLs are preserved. New content lives in `server/content/journal-creators.js`, `journal-affiliates.js` and `journal-hiring.js`; see [the editorial brief](docs/BLOG_CONTENT_BRIEF.md).

**Search configuration:** set `SITE_URL` to the verified canonical public origin, such as `https://your-domain.example` (no path/query/credentials), before publishing. It controls canonical tags, social metadata, guide URLs, robots and sitemap origins. Leave it blank for local request-based URLs. It is not a deployment command and does not change DNS.

**Denver campaign:** `/casting/colorado/denver` is an 18+ Denver, Colorado interest-inquiry destination using the existing private application queue and separate partner choices. The casting hub and Colorado guide link directly to it. It preselects Colorado, records the exact campaign entry path separately from the visitor's actual state, and retains source/creative attribution. It is `noindex,follow` and outside the organic sitemap. Admin application cards include a **Reply by email** action that opens your email app; it does not send an automatic message. [Three ad drafts and two owned-channel posts](campaigns/denver-casting/ADS.md) and a [delivery plan](campaigns/denver-casting/PLAN.md) are ready for review; no ad account, budget, dates, public deployment or paid delivery is activated by this feature.

**State publishing policy:** California, Colorado, Florida, Nevada, New York and Texas have developed state guidance with official planning resources and are initially indexable. The other 44 state conversion pages work for visitors and campaigns but carry `noindex,follow` and stay outside the sitemap until their local editorial material is developed. All remain crawlable so search engines can read those directives. This is an editorial rollout policy, not a guarantee of Google indexing or rankings. To develop another state, update its entry in `server/content/states.js`, verify its resources and guidance, then change `indexable` and `updated` after review.

`/sitemap.xml` lists 72 canonical URLs: the app, creator guide, casting hub, journal hub, publisher-inquiry page, three topic guides, six developed state guides and 58 articles. Editorial `lastmod` values use maintained content dates; routes without a trustworthy modification date omit it. Article `BlogPosting` and breadcrumb metadata match visible content. General casting pages do not claim to be specific job vacancies or use `JobPosting` markup. [Primary-source SEO research](docs/SEO_RESEARCH.md) explains the search and SafeSearch considerations; informational pages on the same adult-content host may still be affected by host classification.

For local checks:

```bash
node --test test/editorial.test.js test/casting-apply.test.js
npm test
npm run build:standalone
npm run check:seo -- http://127.0.0.1:8080
```

The SEO check requires a running server. It reads every sitemap URL, verifies initial HTML, unique titles/descriptions, canonical consistency, indexability, social metadata and parseable JSON-LD, and exits nonzero on failure. It never starts players or follows partner links. `SITE_URL` may differ from the local test origin; the check fetches each canonical path from the supplied test server. It does not measure browser rendering, Core Web Vitals or Google indexing. The homepage now has canonical/social metadata; `/index.html` redirects permanently to `/` while preserving query attribution.

The standalone artifact remains the fan-app demo; the new casting/journal routes require the Node server. This feature adds local page/application behavior, not deployment, email delivery, a payment provider or a live-media service.

### Cam model guide (`/cam-model-guide`)

A server-rendered recruitment guide (indexable by search engines, unlike the `#` app pages): what the job is, how gifts turn into payouts, equipment tiers, setup, show types, growing a fan base, safety, legal/tax basics and a visible FAQ (with Article structured data for the guide), ending in the creator application. Every pay figure (bean value, minimum payout, weekly cap, host-tier bonuses, agency commission) is read from the live economy config, so the page always matches Admin → Economy. `/robots.txt` and `/sitemap.xml` are served too.

### Affiliate partners and rankings (Admin → Affiliates)

One place for every network or store you promote:

- **Rankings** for 7 days / 30 days / 90 days / 12 months: clicks and unique visitors (from x3STAR's own click log), sign-ups, spenders or orders, earnings, **EPC** (earnings per click — the fair way to compare partners that pay differently), join rate, $ per sign-up, and a daily clicks/earnings trend. Sort by any column; "Stats ↗" opens the partner's own dashboard.
- **Partners:** add any network or shop with a short code, status (**active / pending / paused / rejected**), payout plan, affiliate ID and notes. Only **active** partners show links on the site, so you can add a program while it's waiting for approval and switch it on later. Pausing Chaturbate or BongaCams hides all of their links and videos at once.
- **Links:** per partner, add affiliate links and place them in the footer, under the creator application, or in an ad slot's rotation. Clicks go through `/go/a/<id>`; `{placement}` `{source}` `{campaign}` in a link are filled in so the partner's own stats can break down by where the click came from.
- **Reported results:** enter sign-ups, spenders/orders, sales and earnings per day, or import the partner's CSV export (needs `date` and `earnings`/`commission`/`payout` columns; sign-ups, orders and revenue/sales columns are picked up by name).
- Pre-loaded: Chaturbate and BongaCams (active), Streamate/CamBuilder and the GoAffPro doll store (pending, waiting for approval and referral links).

### Live now on Chaturbate (real performers)

Home, Live and Niches show a grid of rooms that are live on Chaturbate right now: thumbnail, name, age, viewers, LIVE/HD/NEW badges, room subject and tags, with tabs for Women, Couples, Trans, Men, Big boobs, Goth and Femdom. The server fetches Chaturbate's affiliate online-rooms API with your campaign code and the visitor's IP (so Chaturbate's geo rules apply), caches it for a minute, and serves the last good copy for up to 15 minutes if the API is down. Rooms under 18, away, with insecure/foreign images or with blocked tags/subjects (minor- or non-consent-implying words) are dropped. Clicks go through `/go/CB/r/<room>` → your room link with `track=<source>_live_grid`. Turn it off in Admin → Partners, or pause Chaturbate in Admin → Affiliates.

### Live right now on BongaCams

A **Chaturbate | BongaCams** switch sits above the category tabs whenever both grids are on. The BongaCams tab uses BongaCash's *API – Models Online* (v1 JSON, `https://bngprm.com/promo.php?c=846478&type=api&api_v=1&api_type=json`), fetched once a minute for the whole site and filtered by gender locally (Women, Couples, Trans, Men). Cards and the room window are the same as Chaturbate's: live thumbnail, name, age, viewers, HD and ⚡ (interactive toy), hometown, and the live chat embed (`embed_chat_url`, only BongaCams hosts carrying your affiliate ID). The same safety rules apply (18+, no ad-style names, blocked words, hidden youth tags). Clicks go through `/go/BC/r/<room>` → your BongaCams tracking link (Admin → Economy → Affiliates → BongaCams). Turn it off or change the affiliate ID in Admin → Partners, or pause BongaCams in Admin → Affiliates.

### Chaturbate affiliate links

Your Chaturbate linking codes are built in (`shared/partners.js`): all three programs (Revshare, Pay per sign-up, Tokens) with campaign `Ji03i` and your room `cock_da_hammer`. The default program is **Revshare**; switch it in **Admin → Partners**.

- **Where links appear:** footer "More live cams" (Female, Couple, Trans, Male, your room, Join free), one partner creative in each ad slot's rotation (marked *Partner*), and "Broadcast on Chaturbate too" under the creator application. Creators who enter their Chaturbate room in Studio → Profile also get an "Also live on Chaturbate" link on their profile.
- **Counting:** every link goes through `/go/p/<placement>` or `/go/CB/<creator>`, so the click is logged in Admin → Traffic before the redirect.
- **Chaturbate stats:** each link carries `track=<source>_<placement>` (e.g. `reddit-spring_footer_female`), so your Chaturbate affiliate stats break down by where on the site the click came from and which campaign brought the visitor. Change the format in Admin → Partners.
- If a program doesn't offer a link type (Tokens has no join pages, for example), the nearest one it does offer is used and Admin → Partners says which.

### BongaCams videos and links

- **Videos page** (`#videos`, linked from Clips and the footer): teaser clips from your BongaCams video export (affiliate ID `846478`), with hover-scrub previews, tag chips and per-performer filtering. Each click goes through `/go/v/<id>` (counted in Admin → Traffic → Top partner videos) and then to the clip's own tracking link.
- **Feed file:** `seed/partner-feeds/bongacams-videos.txt` is imported automatically on first start. Import newer exports in **Admin → Partners → BongaCams video feed** or with `npm run import:feed -- file.txt`. Re-imports update clips and keep your hide choices.
- **Content filter:** clips whose title or tags imply a minor or non-consent (schoolgirl, teen, step-family, forced, asleep…) are never imported; the importer lists what it skipped.
- **Creator links:** "Also live on BongaCams" uses `https://bongacams.com/track?c=846478&csurl=…/{room}` by default (Admin → Economy → Affiliates).

## Going to production

For an intake/referral launch, use `main` and explicitly set `SEED_DEMO=0`, `DEMO_TRAFFIC=0`, `PAYMENTS_MODE=disabled`, `JOB_BILLING_MODE=disabled`, and `SITE_URL` to the verified public HTTPS origin. This supports casting applications, separate partner redirects and employer account/draft intake. It does not activate native paid broadcasting or paid employer publication. The production setup script now uses these defaults for **new** installations; it preserves existing `.env` files, so review an older installation's settings separately. The supplied `.env.example` also starts with demos and purchases disabled; opt in to simulations only for development.

Back up SQLite using its backup API and preserve `.env` and uploads before updating. Verify `/api/health` reports `payments: "disabled"` and `demoTraffic: false`, load `/casting/colorado/denver` and `/employers`, then run `npm run check:seo -- https://your-public-origin.example`. Keep the prior commit and data backup for rollback. Demo rows already present in an existing database need a separate reviewed cleanup or archival operation; changing `SEED_DEMO` does not remove them.

1. Run behind a TLS proxy (Caddy, nginx or Cloudflare) with `NODE_ENV=production`, `COOKIE_SECURE=1` and `TRUST_PROXY=1`. Forward WebSocket upgrades on `/ws`.
2. Set `DEMO_TRAFFIC=0` and `SEED_DEMO=0`, and delete demo rows (`demo=1`) if you seeded them.
3. **Payments:** add a provider in `server/routes/econ.js`. The order flow is already split into create-order → `fulfilOrder(orderId, extRef)`. Call `fulfilOrder` only from your provider's verified webhook. Use a processor that accepts adult merchants (high-risk MCC 5967).
4. **Streaming:** the stage shows each creator's approved preview clip. Live video needs a media server (for example an RTMP/WebRTC SFU). Point creators' encoders at it and swap the stage `<video>` source for the HLS/WebRTC URL.
5. **External chat:** add a relay that normalises each site's event feed into the WS message format (see `docs/API.md`) and calls `broadcast()`.
6. Back up `DATA_DIR`, rotate the admin password, and review rate limits for your traffic.

## Compliance before launch

This codebase has hooks for compliance but does not make you compliant. Before launch:

- **Age and ID verification** for every performer (an integration with a KYC provider), and **18 U.S.C. § 2257** record-keeping. Fill in the custodian of records on the Legal page.
- **Age verification for viewers** where required by law (several US states, the UK and others mandate more than a click-through gate).
- Counsel-reviewed **Terms, Privacy and DMCA** text. The Legal page ships as a clearly marked template.
- Payment-processor content and chargeback rules.
- **Paid mystery boxes:** odds disclosure is built in, but some jurisdictions restrict or ban paid loot boxes. You can make boxes earned-diamonds-only in those regions.
- Moderation staffing: the upload queue, reports and payout approvals are all manual by design.

## Roadmap

- Payment provider integrations (card + crypto) on the existing order/fulfilment flow
- Media server integration for real live video, **multi-guest** rooms and **audio-only** live
- Chat relays for Chaturbate / Stripchat / BongaCams / CAM4 event APIs
- 3D/V-Tuber avatar streaming and AR beauty filters on the broadcast side
- Push notifications for reminders, creator alerts and family wars

## License

Proprietary. All rights reserved.

## Reels funnel (standalone tools in `backend/`, `frontend/`, `docs/`)

Hybrid adult + crypto platform. Reels → age-gated bridge → tracked Chaturbate Revshare + multi-network CPA offers, with creator coins, dropship, and unified chat.

### Funnel stack

- **Frontend**: `frontend/x3star_landing.html` — production-grade landing with live room grid, hover video previews, niches, profiles, unified chat/tips, coin exchange, dropship, age gate.
- **Attribution**: Hydra track scheme (`track=hydra_reel_[niche]` + unique `sid` UUID).
- **Postbacks**: `backend/postback-webhook.js` — click recorder + Chaturbate (or any) postback receiver with niche stats.
- **Proxy**: `backend/cb-proxy-example.js` — CORS proxy for Chaturbate Users Online API v2.
- **Funnel docs**: `docs/x3star_reels_funnel.md` — locked Reels conversion architecture, tour codes, niche recommendations.

### Campaign

- Chaturbate Revshare (campaign `Ji03i`)
- Primary tours: `6hnx`, `gLDS`, `EuIR`, `JpRf`
- Track format: `hydra_reel_[niche]`

### Quick start

```bash
# Postback webhook
node backend/postback-webhook.js

# Chaturbate rooms proxy
node backend/cb-proxy-example.js
```

Open `frontend/x3star_landing.html` locally or serve it.

### Prompt Forge + Voice (adult, opt-in, isolated)

Separate services, off by default (`FORGE_ADULT_ENABLED=1`), never mounted into the marketplace. Real-person likeness and voice are for the verified uploader only, gated by consent. See [`docs/architecture/forge-voice.md`](docs/architecture/forge-voice.md).

```bash
# Prompt Forge API (Node >= 22.13)
cd backend/forge && npm install && npm test
FORGE_ADULT_ENABLED=1 node server.js

# Voice service (Python >= 3.10)
cd services/voice && pip install -r requirements.txt && python -m pytest -q

# Cum Node miner (adult.* queues are off unless the operator opts in)
cd miner/cum-node && pip install -e ".[dev]" && cum-node probe && python -m pytest -q
docker compose -f miner/cum-node/docker-compose.dev.yml up --build   # forge + voice + cum-node, dev stubs
```

### Repo

https://github.com/Cyptopimpinainteazy/Adult-X3Star

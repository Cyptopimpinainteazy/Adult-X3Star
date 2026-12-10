# Denver intake launch — December 1, 2026

The working public origin is **https://casting.x3star.net**. This is an owned, persistent Cloudflare hostname connected to the existing x3star1 server, not a temporary quick-tunnel URL.

- Creator inquiries: https://casting.x3star.net/casting/colorado/denver
- Employer accounts and draft listings: https://casting.x3star.net/employers
- Private application review: https://casting.x3star.net/admin#applications
- Prepared creator/employer announcement copy: [ADS.md](../campaigns/denver-casting/ADS.md)

The owner selected both creator and employer intake with **no paid advertising spend**. No external announcements were posted by this release. Creator inquiries remain free and separate from partner applications. The Denver page does not announce a scheduled audition, active paid production or guaranteed work. Employer paid publication remains disabled because actual pricing/payment instructions have not been approved and configured.

## Verification

Runtime source: `83421f51ef07c7ecd76ffc6974f216b29853a29b`. The full local suite passed **150/150**, with real SQLite, HTTP and WebSocket integration. Standalone build, shell syntax and diff checks passed. Native independent reviewers found no remaining issues in the resulting changes.

The public HTTPS test saved a clearly synthetic inquiry, verified exact campaign and Denver entry details through authenticated Admin, rejected duplicates and missing adult confirmation, blocked cross-origin writes and anonymous private-queue reads, then restarted the actual production service. The application and session survived. The synthetic record was rejected afterward and is excluded from pending customer leads. All 43 existing users and the pre-existing application were preserved; 42 demo logins were disabled and 16 demo creators suspended. Public demo community/leaderboard entries are hidden through their suspended owners; records remain recoverable.

Public WSS hello/ping/pong works for the exact configured alias and intended canonical origin; unlisted origins return 403. The accepted alias is explicitly configured through `WS_ALLOWED_ORIGINS`; API origin checks and session authorization remain enabled. Native livestream media and card processing are separate, unconnected integrations.

The SEO gate passed all **72** sitemap pages, including 58 articles and three topic guides. Denver remains `noindex,follow`, linked from the casting hub and Colorado guide. This is crawlable-content verification, not evidence of search indexing, rankings, client acquisition or revenue. Browser visual review was unavailable.

Machine-readable evidence: [launch record](../audit-artifacts/denver-launch-20261201.json), [public inquiry test](../audit-artifacts/denver-public-intake-20261201.json), [public WebSocket test](../audit-artifacts/denver-public-websocket-20261201.json).

## Domain and operation

`x3star.live` remains the intended canonical origin. Vercel accepted the registrar change to `elmo.ns.cloudflare.com` and `tegan.ns.cloudflare.com`; the `.live` registry published the new delegation. Cloudflare zone activation and resolver propagation were still pending at the recorded check. The same tunnel already has the apex/www ingress, so the intended domain does not require another app deployment once activation finishes. Use the working owned address above meanwhile.

The existing `x3star` and `cloudflared-dx3hack-faucet` services are enabled at boot. `SEED_DEMO=0`, `DEMO_TRAFFIC=0`, `PAYMENTS_MODE=disabled`, and `JOB_BILLING_MODE=disabled` are explicit on the server. `SITE_URL=https://x3star.live` retains intended-domain canonicals; `WS_ALLOWED_ORIGINS=https://casting.x3star.net` permits the working browser alias.

Admin application cards have a **Reply by email** action that opens the operator's email app. Review and follow up manually; no automatic applicant email or notification service is configured. Employer review uses the existing Admin → Employer directory workflow. No test invoice should be counted as revenue.

Verify without creating another synthetic applicant:

```bash
curl -fsS https://casting.x3star.net/api/health
node scripts/check-seo.js https://casting.x3star.net
```

The application endpoint is rate limited. The stored launch evidence already includes the production mutation/restart test; repeating it unnecessarily adds diagnostic applications and consumes the same limits as applicants.

## Recovery

The pre-launch consistent SQLite backup, original environment and source commit are in `/home/lojak/x3star-backups/denver-launch-20261201-1796149483/`, with restricted permissions. Tunnel configuration backups are recorded in the launch JSON; existing faucet/swarm routes were preserved and checked after restart. Credentials and database contents are not committed.

`9a20a9080d0fd983ef2e77f30b6d688127650e1a` is the prior verified intake implementation; it accepts HTTP inquiries but lacks the alias WebSocket fix. App rollback should preserve the current database and working tunnel. Restoring the original Vercel/home-IP DNS would recreate the blocked incoming-WAN path; retain the outbound tunnel when recovering the app.

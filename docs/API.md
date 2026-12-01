# x3STAR API

JSON over HTTPS. Sessions use an `httpOnly` cookie (`x3s_sid`). State-changing requests must come from the same origin (the `Origin` header is checked) and be JSON or multipart. Errors look like `{ "error": { "code": "...", "message": "..." } }`.

## Public
| Method | Path | Notes |
|---|---|---|
| GET | `/api/health` | `{ ok, payments, demoTraffic, clients }` |
| GET | `/api/config` | Effective economy config + gacha odds |
| GET | `/api/creators` · `/api/creators/:id` | Approved creators. `:id` adds gallery, products, pinned product, top fans |
| GET | `/api/stories` | Approved stories from the last 24 h, grouped by creator |
| GET | `/api/clips` | Approved gallery videos for the Clips feed |
| GET | `/api/leaderboard/gifters?days=7` | Top gifters |
| GET | `/api/families` · `/api/families/:id` | Family leaderboard (week points), roster |
| GET | `/api/pk` · `/api/war` | Current PK battle (with `final` {sec, multiplier}, each side's win `streak`, and the last round's MVP `reward`), family war window |
| GET | `/api/rankings/hourly` | `{ hourly: { key, startsAt, endsAt, top: [{rank, id, name, diamonds}], last: [top 3 of the previous hour] } }` — real gifts only |
| GET | `/api/fanclub/:creatorId` | `{ club: { creatorId, name, tag, members, joinCost, top: [{name, intimacy, level}] }, me }` — `me` is your fan status when signed in |
| POST | `/api/apply` | Creator/agent application `{ email, stage, niche, hours, sites[], note, adult:true, agentCode? }` |
| GET | `/go/:site/:creator?c=&s=` | Logs a click on a creator's "Also live on" link and redirects (302). Chaturbate uses the partner config; other sites use their URL template |
| GET | `/go/a/:id?c=&s=` | Logs a click on an Affiliates-registry link and redirects (302) — active partners only |
| GET | `/go/v/:id?c=&s=` | Logs a partner-video click and redirects (302) to the clip's BongaCams tracking link |
| GET | `/api/partner-videos?tag=&performer=&limit=&offset=` | Partner videos (newest first) with the top tags |
| GET | `/go/p/:placement?c=&s=` | Logs a click on a site partner placement (footer, partner ad, apply page) and redirects (302) to the Chaturbate affiliate URL |

## Auth & account
`POST /api/auth/register { email, name, password, adult:true, ref? }` · `POST /api/auth/login` · `POST /api/auth/logout` · `POST /api/auth/password { current, next }` · `GET /api/me` · `POST /api/me/avatar` (multipart `file`) · `GET /api/me/history` · `POST /api/reports { targetType, targetId, reason }`

## Fan economy (`/api/econ`, signed in)
| POST | Body | Result |
|---|---|---|
| `/daily` | — | Day reward, streak, level-ups, free box on day 7 |
| `/watch` | `{ seconds, room? }` | Heartbeat (≤ 75 s counted); `room` = the creator on screen, whose fan club earns the minutes |
| `/watch/claim` | `{ i }` | Opens chest i |
| `/gift` | `{ creatorId, giftId, qty }` | Deducts diamonds, credits beans, broadcasts over WS, adds PK points (`pkPoints`, `pkMultiplier` ×2 in the final rush), family points, fan intimacy and mission progress |
| `/missions/claim` · `/missions/chest` | `{ id }` · `{ i }` | Claim a finished daily mission (adds Heat) · open Heat chest i |
| `/fanclub/join` | `{ creatorId }` | Pays `fanClub.joinCost` 💎 to her as beans (booked as gift `fanclub`), broadcasts `fanjoin` |
| `/fanclub/checkin` · `/fanclub/leave` | `{ creatorId }` | Daily fan check-in (once per club per day) · leave the club (intimacy is lost) |
| `/store/buy` · `/equip` | `{ itemId }` · `{ slot, itemId\|null }` | Cosmetics |
| `/vip` · `/vip/rebate` | `{ tier }` | VIP purchase/renewal, daily rebate |
| `/gacha` | `{ boxId, count: 1\|10 }` | Results with rarity, pity state |
| `/event/claim` | — | Weekly event reward |
| `/limits` | `{ dailyCapUsd }` | Lowering is immediate; raising waits for the cooldown |
| `/purchase` | `{ packId }` | `PAYMENTS_MODE=test` credits instantly |

Every response includes `econ`: the full economy summary (balance, level, VIP, daily, watch, event, inventory, equipped, limits).

## Creator Studio (`/api/studio`, role creator; admins can pass `?as=<creatorId>`)
`GET /` (profile, uploads, products, payouts, analytics) · `PUT /profile` · `POST /live { live }` (needs KYC) · `POST /upload` (multipart `file`, `kind`: avatar\|cover\|gallery\|story\|product, `caption`) · `PATCH /upload/:id { caption }` · `DELETE /upload/:id` · `POST|PUT|DELETE /products[/:id]` · `POST /pin { productId }` · `POST /convert { beans }` · `POST /payout { beans, method }` (needs KYC; minimum and weekly cap apply)

## Agency (role agent)
`GET /api/agency` · `POST /api/agency/payout { beans, method }`

## Admin (`/api/admin`, role admin)
`GET /overview` · `GET /applications?status=` · `POST /applications/:id { status }` (approval returns `tempPassword` for new accounts) · `GET /users?q=&role=` · `POST /users/:id { role?, banned?, grantDiamonds?, grantItem?, reason? }` · `GET /creators` · `POST /creators/:id { status?, kyc?, featured?, live?, baseViewers? }` · `GET /uploads?status=` · `POST /uploads/:id { status, reason? } | { delete:true }` · `GET /payouts?status=` · `POST /payouts/:id { status, note? }` · `GET /reports` · `POST /reports/:id` · `GET /traffic?days=` · `GET|PUT /config { overrides }` · `GET /ledger` · `GET /audit`

## WebSocket `/ws`
Server → client: `hello` (with `pk` and `hourly`), `chat`, `gift`, `enter`, `fanjoin`, `pk`, `hourly` (the ranking, at most every 1.5 s after a gift and at each new hour), `reward` (to the winner's own sockets: `{ kind:'pk', pk, creator, xp, badge, mvp, econ }`), `error`. Client → server: `{ type:'join', room }`, `{ type:'chat', room, text }` (signed in, rate-limited, earns chat XP, mission progress and fan intimacy), `{ type:'ping' }`.

Gift message: `{ type:'gift', id, site:'X3', room, user, giftId, qty, diamonds, fx, level, vip, cosmetics, fan }`. `chat`, `gift`, `enter` and `fanjoin` carry `fan: { tag, level, lit }` when the sender is in that room's fan club.

To merge external sites (Chaturbate, Stripchat, …) into the same stream, run a relay that turns each site's event feed into `chat` / `tip` messages (`{ type:'tip', site:'CB', room, user, amount, text }`) and broadcasts them through `server/ws.js` → `broadcast()`.

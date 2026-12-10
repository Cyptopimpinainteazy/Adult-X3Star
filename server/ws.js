'use strict';
/* Realtime hub: unified chat, gifts, entrances, PK battles (final rush, win streaks, MVP rewards),
   the hourly creator ranking, optional demo traffic. */
const { WebSocketServer } = require('ws');
const crypto = require('node:crypto');
const cfg = require('./config');
const { all, get, run } = require('./db');
const { parseCookies, userForToken, COOKIE } = require('./auth');
const S = require('./services');

let wss = null;
const clients = new Set();
const id = () => crypto.randomBytes(6).toString('hex');

function send(ws, msg) { if (ws.readyState === 1) ws.send(JSON.stringify(msg)); }
function broadcast(msg) { const data = JSON.stringify(msg); for (const ws of clients) if (ws.readyState === 1) ws.send(data); }
/** Every open socket of one signed-in user (their reward notices). The session is re-checked per socket:
    a socket left open after logout, a password change or expiry gets nothing private. */
function sendToUser(userId, msg) {
  const data = JSON.stringify(msg);
  for (const ws of clients) {
    if (!ws.user || ws.user.id !== userId || ws.readyState !== 1) continue;
    const u = userForToken(ws.token);
    if (u && u.id === userId) ws.send(data);
  }
}

/* ---------------- PK battles ---------------- */
const pk = { id: null, phase: 'idle', a: null, b: null, endsAt: 0, nextAt: 0, winner: null, mvp: {}, reward: null };
const liveCreators = () => all("SELECT id, name FROM creators WHERE status = 'approved' AND live = 1");
/** Consecutive PK wins, from the newest finished round back. */
function winStreak(creatorId) {
  let n = 0;
  for (const r of all('SELECT winner_id FROM pk_results WHERE a_id = ? OR b_id = ? ORDER BY ended_at DESC LIMIT 50', creatorId, creatorId)) { if (r.winner_id !== creatorId) break; n++; }
  return n;
}
function pkPublic() {
  const c = S.econConfig().pk;
  const mvp = Object.values(pk.mvp).sort((x, y) => y.d - x.d).slice(0, 3).map(v => ({ name: v.name, diamonds: v.d, side: v.side }));
  return { id: pk.id, phase: pk.phase, a: pk.a, b: pk.b, endsAt: pk.endsAt, nextAt: pk.nextAt, winner: pk.winner, mvp, reward: pk.reward,
    final: { sec: c.finalSec || 0, multiplier: c.finalMultiplier || 1 }, now: Date.now() };
}
function pkStart() {
  const live = liveCreators(); if (live.length < 2) { pk.phase = 'idle'; return; }
  const shuffled = live.sort(() => Math.random() - 0.5);
  const c = S.econConfig().pk, side = (x) => ({ id: x.id, name: x.name, score: 0, streak: winStreak(x.id) });
  Object.assign(pk, { id: id(), phase: 'live', a: side(shuffled[0]), b: side(shuffled[1]), endsAt: Date.now() + c.durationSec * 1000, nextAt: 0, winner: null, mvp: {}, reward: null });
  broadcast({ type: 'pk', state: pkPublic() });
}
function pkEnd() {
  const c = S.econConfig(), now = Date.now();
  pk.phase = 'result';
  pk.winner = pk.a.score === pk.b.score ? 'draw' : pk.a.score > pk.b.score ? 'a' : 'b';
  pk.nextAt = now + c.pk.cooldownSec * 1000;
  const win = pk.winner === 'draw' ? null : pk[pk.winner];
  const backers = win ? Object.values(pk.mvp).filter(v => v.side === pk.winner).sort((x, y) => y.d - x.d) : [];
  const top = backers[0] || null;
  if (win) { win.streak = (win.streak || 0) + 1; pk[pk.winner === 'a' ? 'b' : 'a'].streak = 0; }
  else { pk.a.streak = 0; pk.b.streak = 0; }
  // the MVP badge goes to the winning side's top backer only when that is a signed-in fan (never demo traffic)
  pk.reward = top ? { name: top.name, badge: !!top.uid, hours: c.pk.mvpBadgeHours } : null;
  try {
    run('INSERT INTO pk_results (id, a_id, b_id, a_score, b_score, winner_id, mvp_name, mvp_user_id, ended_at) VALUES (?,?,?,?,?,?,?,?,?)',
      pk.id, pk.a.id, pk.b.id, pk.a.score, pk.b.score, win ? win.id : null, top ? top.name : null, top && top.uid ? top.uid : null, now);
  } catch (e) { console.error('[pk] result not saved:', e.message); }
  for (const v of backers) {
    if (!v.uid) continue;
    try {
      const out = S.withEcon(v.uid, 'pk_win', (s, conf, t) => S.E.pkReward(s, conf, t, { points: v.d, mvp: v === top }));
      sendToUser(v.uid, { type: 'reward', kind: 'pk', pk: pk.id, creator: win.name, ...out.result, econ: out.summary });
    } catch (e) { console.error('[pk] reward failed:', e.message); }
  }
  broadcast({ type: 'pk', state: pkPublic() });
}
/** The side ('a' | 'b') a creator holds in the live PK, or null. */
function pkSide(creatorId) {
  if (pk.phase !== 'live') return null;
  return pk.a.id === creatorId ? 'a' : pk.b.id === creatorId ? 'b' : null;
}
/** Add a gift to the live PK (×finalMultiplier in the final rush). Returns { side, points, mult } or null. */
function pkGift(creatorId, diamonds, userName, userId) {
  const side = pkSide(creatorId); if (!side) return null;
  const c = S.econConfig(), now = Date.now();
  const mult = S.E.pkMultiplier(pk.endsAt, now, c), points = S.E.pkPoints(diamonds, pk.endsAt, now, c);
  pk[side].score += points;
  const key = side + ':' + userName, m = pk.mvp[key] || (pk.mvp[key] = { name: userName, d: 0, side, uid: null });
  m.d += points; if (userId) m.uid = userId;
  broadcast({ type: 'pk', state: pkPublic() });
  return { side, points, mult };
}

/* ---------------- hourly creator ranking (real gifts only — demo traffic never counts) ---------------- */
function hourlyRows(from, to, limit) {
  return all(`SELECT g.creator_id AS id, c.name, SUM(g.diamonds) AS diamonds FROM gifts g JOIN creators c ON c.id = g.creator_id
              WHERE g.created_at >= ? AND g.created_at < ? AND c.status = 'approved'
              GROUP BY g.creator_id ORDER BY diamonds DESC, MIN(g.created_at) ASC LIMIT ?`, from, to, limit);
}
function hourlyPublic() {
  const c = S.econConfig(), now = Date.now(), w = S.E.hourWindow(now, c);
  const rank = (rows) => rows.map((r, i) => ({ rank: i + 1, id: r.id, name: r.name, diamonds: r.diamonds }));
  return { key: w.key, startsAt: w.startsAt, endsAt: w.endsAt, now,
    top: rank(hourlyRows(w.startsAt, w.endsAt, (c.hourly && c.hourly.top) || 10)), last: rank(hourlyRows(w.startsAt - 3600000, w.startsAt, 3)),
    // this hour's total for every live creator, so the stage can say exactly what an unranked one needs
    live: Object.fromEntries(all(`SELECT g.creator_id AS id, SUM(g.diamonds) AS d FROM gifts g JOIN creators c ON c.id = g.creator_id
      WHERE g.created_at >= ? AND g.created_at < ? AND c.status = 'approved' AND c.live = 1 GROUP BY g.creator_id`, w.startsAt, w.endsAt).map(r => [r.id, r.d])) };
}
let hourlyTimer = null;
function broadcastHourly() { try { broadcast({ type: 'hourly', ranking: hourlyPublic() }); } catch (e) { console.error('[hourly]', e.message); } }
/** A gift landed: send the new ranking, at most once every 1.5 s. */
function hourlyTouch() {
  if (hourlyTimer) return;
  hourlyTimer = setTimeout(() => { hourlyTimer = null; broadcastHourly(); }, 1500);
  if (hourlyTimer.unref) hourlyTimer.unref();
}

let hourKey = null;
function tick() {
  const now = Date.now();
  if (pk.phase === 'live' && now >= pk.endsAt) pkEnd();
  else if ((pk.phase === 'result' && now >= pk.nextAt) || pk.phase === 'idle') pkStart();
  const k = S.E.hourWindow(now, S.econConfig()).key;
  if (hourKey !== null && k !== hourKey) broadcastHourly();
  hourKey = k;
}

/* ---------------- demo traffic ---------------- */
const DEMO_USERS = ['nightowl_88', 'velvetdrip', 'k1ngpin', 'midnightrider', 'shadowtip', 'blk_card', 'neonwolf', 'quietwhale', 'dr.feelgood', 'satoshi_simp', 'heelsandhex', 'lowkey_lex', 'vanta', 'cashmere_cole', 'm0nolith', 'sugarvault', 'ghostfacepay', 'hexrider', 'obsidian_ox', 'gold_tooth', 'nocturne', 'the_regular'];
const DEMO_LINES = ['🔥🔥🔥', 'that lighting tho', 'goal when?', 'just got here', 'the playlist tonight is elite', 'best room on the floor rn', 'say hi to chat 💕', 'love the new set', 'PK time let\'s go', 'family war tonight?', 'who\'s MVP rn', 'VIP gang ♛'];
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const demoLevel = (name) => 5 + ([...name].reduce((a, c) => a + c.charCodeAt(0), 0) % 45);
function demoTick() {
  const live = liveCreators(); if (!live.length) return;
  const c = pick(live), user = pick(DEMO_USERS), r = Math.random();
  const lvl = demoLevel(user), vip = lvl > 40 ? 3 : lvl > 30 ? 2 : lvl > 22 ? 1 : 0;
  const base = { id: id(), site: pick(['CB', 'SC', 'BC', 'C4', 'X3']), room: c.id, user, level: lvl, vip, demo: true, ts: Date.now() };
  if (r < 0.14) {
    const gifts = S.econConfig().gifts.filter(g => !g.vip || g.vip <= vip);
    const g = Math.random() < 0.85 ? pick(gifts.slice(0, 7)) : pick(gifts);
    const qty = g.price < 50 ? pick([1, 1, 5, 10, 66]) : 1, diamonds = g.price * qty;
    broadcast({ ...base, site: 'X3', type: 'gift', giftId: g.id, qty, diamonds, text: `sent ${g.name}` });
    pkGift(c.id, diamonds, user);
  } else if (r < 0.18) {
    broadcast({ ...base, site: 'X3', type: 'enter', entrance: vip ? `ent_vip${vip}` : pick(['ent_spark', 'ent_rose', 'ent_lambo']) });
  } else {
    broadcast({ ...base, type: 'chat', text: pick(DEMO_LINES) });
  }
}

/* ---------------- connection handling ---------------- */
function verifyOrigin({ origin, req }, done) {
  if (!origin) return done(true); // Non-browser clients may omit Origin.
  try {
    const source = new URL(origin);
    let protocol = req.socket.encrypted ? 'https' : 'http';
    if (cfg.TRUST_PROXY && req.headers['x-forwarded-proto']) protocol = req.headers['x-forwarded-proto'].split(',')[0].trim();
    const expected = cfg.SITE_URL || `${protocol}://${req.headers.host}`;
    const plain = ['http:', 'https:'].includes(source.protocol) && !source.username && !source.password && source.pathname === '/' && !source.search && !source.hash;
    done(plain && (source.origin === expected || cfg.WS_ALLOWED_ORIGINS.includes(source.origin)), 403);
  } catch { done(false, 403); }
}

function init(server) {
  wss = new WebSocketServer({ server, path: '/ws', maxPayload: 8 * 1024, verifyClient: verifyOrigin });
  wss.on('connection', (ws, req) => {
    const token = parseCookies(req.headers.cookie)[COOKIE];
    const user = userForToken(token);
    ws.user = user ? { id: user.id, name: user.name } : null; ws.token = token;
    ws.room = null; ws.lastChat = 0; ws.alive = true;
    clients.add(ws);
    let hourly = null; try { hourly = hourlyPublic(); } catch {}
    send(ws, { type: 'hello', user: ws.user, pk: pkPublic(), hourly, demo: cfg.DEMO_TRAFFIC });
    ws.on('pong', () => { ws.alive = true; });
    ws.on('close', () => clients.delete(ws));
    ws.on('message', (raw) => {
      let m; try { m = JSON.parse(raw); } catch { return; }
      if (!m || typeof m !== 'object') return;
      if (m.type === 'ping') return send(ws, { type: 'pong', ts: Date.now() });
      if (m.type === 'join') {
        const room = typeof m.room === 'string' && get("SELECT id FROM creators WHERE id = ? AND status = 'approved'", m.room) ? m.room : null;
        ws.room = room;
        const u = userForToken(token);   // re-checked per message: a revoked or banned session stops here
        if (room && u) {
          const ident = S.chatIdentity(u, room);
          if (ident.entrance || ident.vip) broadcast({ type: 'enter', id: id(), site: 'X3', room, user: u.name, level: ident.level, vip: ident.vip, fan: ident.fan, entrance: ident.entrance || `ent_vip${ident.vip}`, ts: Date.now() });
        }
        return;
      }
      if (m.type === 'chat') {
        const u = userForToken(token);
        if (!u) return send(ws, { type: 'error', code: 'auth_required', message: 'Sign in to chat' });
        const now = Date.now(); if (now - ws.lastChat < 900) return send(ws, { type: 'error', code: 'rate_limited', message: 'Slow down' });
        const text = String(m.text || '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 280); if (!text) return;
        const room = typeof m.room === 'string' && get("SELECT id FROM creators WHERE id = ? AND status = 'approved'", m.room) ? m.room : null;
        ws.lastChat = now;
        let ident;
        try { S.withEcon(u.id, 'chat_xp', (s, c, t) => S.E.chatXp(s, c, t, room)); ident = S.chatIdentity(get('SELECT * FROM users WHERE id = ?', u.id), room); } catch { ident = S.chatIdentity(u, room); }
        broadcast({ type: 'chat', id: id(), site: 'X3', room, user: u.name, text, level: ident.level, vip: ident.vip, cosmetics: ident.cosmetics, fan: ident.fan, ts: now });
      }
    });
  });
  const heartbeatTimer = setInterval(() => { for (const ws of clients) { if (!ws.alive) { ws.terminate(); clients.delete(ws); continue; } ws.alive = false; try { ws.ping(); } catch {} } }, 30000).unref();
  const pkTimer = setInterval(tick, 1000).unref();
  let demoTimer;
  if (cfg.DEMO_TRAFFIC) (function loop() { demoTimer = setTimeout(() => { try { demoTick(); } catch {} loop(); }, 700 + Math.random() * 1600).unref(); })();
  server.once('close', () => { clearInterval(heartbeatTimer); clearInterval(pkTimer); clearTimeout(demoTimer); });
}

module.exports = { init, broadcast, sendToUser, pkGift, pkSide, pkPublic, hourlyPublic, hourlyTouch, clientCount: () => clients.size };

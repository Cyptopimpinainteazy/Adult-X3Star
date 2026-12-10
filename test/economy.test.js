'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../shared/economy.js');

const cfg = E.mergeConfig(E.DEFAULT_CONFIG, { dayOffsetMinutes: 0 });
const DAY = 86400000;
const T0 = Date.UTC(2026, 10, 16, 12); // Monday noon UTC
const seq = (...vals) => { let i = 0; return () => vals[i++ % vals.length]; };

test('new state starts with welcome diamonds and level 1', () => {
  const s = E.newState(cfg, T0);
  assert.equal(s.diamonds, cfg.welcomeDiamonds);
  assert.equal(E.levelInfo(0, cfg).level, 1);
});

test('daily check-in: once per day, streak grows, breaks after a missed day', () => {
  const s = E.newState(cfg, T0);
  const r1 = E.claimDaily(s, cfg, T0, Math.random);
  assert.equal(r1.day, 1); assert.equal(r1.diamonds, 10);
  assert.throws(() => E.claimDaily(s, cfg, T0 + 1000, Math.random), { code: 'already_claimed' });
  const r2 = E.claimDaily(s, cfg, T0 + DAY, Math.random);
  assert.equal(r2.day, 2); assert.equal(r2.streak, 2);
  const r3 = E.claimDaily(s, cfg, T0 + 3 * DAY, Math.random); // skipped a day
  assert.equal(r3.day, 1); assert.equal(r3.streak, 1);
});

test('day 7 check-in opens a free Velvet Box', () => {
  const s = E.newState(cfg, T0);
  let last;
  for (let d = 0; d < 7; d++) last = E.claimDaily(s, cfg, T0 + d * DAY, seq(0.5));
  assert.equal(last.day, 7);
  assert.ok(last.box && last.box.cost === 0 && last.box.results.length === 1);
});

test('watch chests unlock by minutes, heartbeat is capped, chests claim once', () => {
  const s = E.newState(cfg, T0);
  E.tickWatch(s, cfg, T0, 10_000); // capped to watchMaxTickSec
  assert.equal(s.watch.seconds, cfg.watchMaxTickSec);
  assert.throws(() => E.claimWatchChest(s, cfg, T0, 1), { code: 'not_ready' });
  const before = s.diamonds;
  const r = E.claimWatchChest(s, cfg, T0, 0);
  assert.equal(r.diamonds, 2); assert.equal(s.diamonds, before + 2);
  assert.throws(() => E.claimWatchChest(s, cfg, T0, 0), { code: 'already_claimed' });
  const next = E.watchStatus(s, cfg, T0 + DAY);
  assert.equal(next.seconds, 0, 'watch time resets daily');
});

test('gifts cost diamonds, award xp + beans, respect VIP gates', () => {
  const s = E.newState(cfg, T0); s.diamonds = 2000;
  const g = E.sendGift(s, cfg, T0, 'champagne', 2);
  assert.equal(g.cost, 198); assert.equal(g.beans, 198); assert.equal(g.fx, 'burst');
  assert.equal(s.diamonds, 1802 + g.levelUps.reduce((a, u) => a + u.diamonds, 0)); assert.equal(s.xp, 198);
  assert.throws(() => E.sendGift(s, cfg, T0, 'crown', 1), { code: 'vip_required' });
  assert.throws(() => E.sendGift(s, cfg, T0, 'penthouse', 1), { code: 'insufficient' });
});

test('level ups pay diamonds and milestone items', () => {
  const s = E.newState(cfg, T0);
  const ups = E.addXp(s, 5000, cfg, T0);
  assert.ok(ups.length >= 5);
  assert.ok(s.inventory.nc_pink, 'level 5 grants Hot Pink name color');
});

test('VIP: buy, renew at discount within grace, rebate once per day, items expire', () => {
  const s = E.newState(cfg, T0); s.diamonds = 10000;
  const b = E.buyVip(s, cfg, T0, 1);
  assert.equal(b.price, 1200); assert.equal(E.vipTier(s, T0), 1);
  assert.ok(s.inventory.ent_vip1.exp);
  const q = E.vipQuote(s, cfg, T0 + 29 * DAY, 1);
  assert.equal(q.isRenew, true); assert.equal(q.price, 480);
  E.claimVipRebate(s, cfg, T0);
  assert.throws(() => E.claimVipRebate(s, cfg, T0 + 60_000), { code: 'already_claimed' });
  E.ensure(s, cfg, T0 + 31 * DAY);
  assert.equal(E.vipTier(s, T0 + 31 * DAY), 0);
  assert.equal(s.inventory.ent_vip1, undefined);
});

test('cosmetics: buy once, equip only owned items in the right slot', () => {
  const s = E.newState(cfg, T0); s.diamonds = 1000;
  E.buyItem(s, cfg, T0, 'flt_noir');
  assert.throws(() => E.buyItem(s, cfg, T0, 'flt_noir'), { code: 'owned' });
  assert.throws(() => E.buyItem(s, cfg, T0, 'flt_vhs'), { code: 'not_for_sale' });
  E.equip(s, cfg, T0, 'filter', 'flt_noir');
  assert.equal(s.equipped.filter, 'flt_noir');
  assert.throws(() => E.equip(s, cfg, T0, 'frame', 'flt_noir'), { code: 'bad_input' });
  assert.throws(() => E.equip(s, cfg, T0, 'frame', 'frm_halo'), { code: 'not_owned' });
});

test('mystery box pity guarantees epic and legendary', () => {
  const s = E.newState(cfg, T0); s.diamonds = 1e6;
  const box = cfg.gacha.boxes[0];
  // rng always 0.01 → common roll every time; pity must force epic by pull 15
  let sawEpic = false;
  for (let i = 0; i < box.pity.epic; i++) { const r = E.rollGacha(s, cfg, T0, 'velvet', 1, seq(0.01)); if (r.results[0].rarity === 'epic') sawEpic = true; }
  assert.ok(sawEpic);
  let sawLegend = false;
  for (let i = 0; i < box.pity.legendary; i++) { const r = E.rollGacha(s, cfg, T0, 'velvet', 1, seq(0.01)); if (r.results[0].rarity === 'legendary') sawLegend = true; }
  assert.ok(sawLegend);
});

test('ten-pull uses discounted price and duplicates refund diamonds', () => {
  const s = E.newState(cfg, T0); s.diamonds = 5000;
  const r = E.rollGacha(s, cfg, T0, 'velvet', 10, seq(0.01, 0.9));
  assert.equal(r.cost, 540); assert.equal(r.results.length, 10);
  assert.ok(r.results.some(x => x.duplicate || x.diamonds));
});

test('purchases: first purchase doubled, daily cap enforced, raising cap waits for cooldown', () => {
  const s = E.newState(cfg, T0);
  const q = E.creditPurchase(s, cfg, T0, 'd60');
  assert.equal(q.first, 60);
  E.setDailyCap(s, cfg, T0, 5);
  assert.throws(() => E.creditPurchase(s, cfg, T0, 'd300'), { code: 'cap_reached' });
  const raise = E.setDailyCap(s, cfg, T0, 500);
  assert.equal(raise.dailyCapUsd, 5); assert.ok(raise.pending);
  E.ensure(s, cfg, T0 + 25 * 3600000);
  assert.equal(s.limits.dailyCapUsd, 500);
});

test('weekly event tracks gifted diamonds and pays once', () => {
  const s = E.newState(cfg, T0); s.diamonds = 2000;
  E.sendGift(s, cfg, T0, 'ring', 1);
  const st = E.eventStatus(s, cfg, T0);
  assert.equal(st.done, true);
  const r = E.claimEvent(s, cfg, T0);
  assert.equal(r.diamonds, 100); assert.ok(s.inventory.bdg_event);
  assert.throws(() => E.claimEvent(s, cfg, T0), { code: 'already_claimed' });
  assert.equal(E.eventStatus(s, cfg, T0 + 7 * DAY).progress, 0, 'resets next week');
});

test('creator beans convert and pay out with minimum', () => {
  assert.deepEqual(E.convertBeans(1000, 400, cfg), { beans: 400, diamonds: 400 });
  assert.throws(() => E.payoutQuote(1000, 1000, cfg), { code: 'below_min' });
  assert.equal(E.payoutQuote(10000, 10000, cfg).usd, 80);
});

/* ---------- daily missions + Heat ---------- */
test('daily missions: engine actions progress them, each claims once for Heat, Heat opens the chest ladder', () => {
  const s = E.newState(cfg, T0); s.diamonds = 5000;
  E.claimDaily(s, cfg, T0, Math.random);
  assert.throws(() => E.claimMission(s, cfg, T0, 'gift1'), { code: 'not_ready' });
  E.sendGift(s, cfg, T0, 'rose', 1, 'luna');
  E.sendGift(s, cfg, T0, 'champagne', 1, 'luna');               // 1 + 99 = 100 💎 → gift99
  for (let i = 0; i < 5; i++) E.chatXp(s, cfg, T0, 'luna');
  for (let i = 0; i < 9; i++) E.tickWatch(s, cfg, T0 + i * 1000, 75); // 675 s → 11 minutes
  let st = E.missionStatus(s, cfg, T0);
  for (const id of ['checkin', 'gift1', 'gift99', 'chat5', 'watch10']) assert.equal(st.daily.find(m => m.id === id).ready, true, id);
  assert.equal(st.daily.find(m => m.id === 'pk1').ready, false);
  const r = E.claimMission(s, cfg, T0, 'checkin');
  assert.equal(r.heat, 10); assert.equal(r.totalHeat, 10);
  assert.throws(() => E.claimMission(s, cfg, T0, 'checkin'), { code: 'already_claimed' });
  assert.throws(() => E.claimMission(s, cfg, T0, 'nope'), { code: 'not_found' });
  ['gift1', 'gift99', 'chat5', 'watch10'].forEach(id => E.claimMission(s, cfg, T0, id));
  st = E.missionStatus(s, cfg, T0);
  assert.equal(st.heat, 80);
  assert.deepEqual(st.chests.map(c => c.ready), [true, true, true, true, false]);
  assert.equal(st.readyCount, 4);
  assert.throws(() => E.claimHeatChest(s, cfg, T0, 4, Math.random), { code: 'not_ready' });
  const c0 = E.claimHeatChest(s, cfg, T0, 0, Math.random);
  assert.equal(c0.diamonds, 5);
  assert.throws(() => E.claimHeatChest(s, cfg, T0, 0, Math.random), { code: 'already_claimed' });
  const tomorrow = E.missionStatus(s, cfg, T0 + DAY);
  assert.equal(tomorrow.heat, 0); assert.ok(tomorrow.daily.every(m => !m.done && !m.claimed), 'missions reset daily');
});

test('the 100-Heat chest opens a free Velvet Box; VIP bonus applies to chest diamonds', () => {
  const s = E.newState(cfg, T0); s.diamonds = 2000;
  E.buyVip(s, cfg, T0, 1);
  s.missions = { day: E.dayKey(T0, cfg), progress: {}, claimed: [], heat: 100, chests: [] };
  const r = E.claimHeatChest(s, cfg, T0, 4, seq(0.5));
  assert.ok(r.box && r.box.cost === 0 && r.box.results.length === 1);
  assert.equal(r.diamonds, 33, '30 💎 + 10% VIP');
});

test('progressMission caps at the goal; free boxes and unused types change nothing', () => {
  const s = E.newState(cfg, T0);
  E.progressMission(s, cfg, T0, 'pk_gift', 5);
  assert.equal(E.missionStatus(s, cfg, T0).daily.find(m => m.id === 'pk1').progress, 1);
  E.progressMission(s, cfg, T0, 'box', 3);                         // no default mission uses 'box'
  assert.deepEqual(Object.keys(s.missions.progress), ['pk1']);
  const withBox = E.mergeConfig(cfg, { missions: { daily: [{ id: 'b1', type: 'box', goal: 1, heat: 5, label: 'Open a box' }] } });
  const t = E.newState(withBox, T0); t.diamonds = 1000;
  E.claimDaily(t, withBox, T0, seq(0.5));                         // day 1, no box
  t.daily.streak = 6;                                              // tomorrow's claim is day 7 → free box
  const d7 = E.claimDaily(t, withBox, T0 + DAY, seq(0.5));
  assert.equal(d7.day, 7); assert.ok(d7.box, 'day 7 opened its free box');
  assert.equal(E.missionStatus(t, withBox, T0 + DAY).daily[0].progress, 0, 'a free box is not a paid open');
  E.rollGacha(t, withBox, T0 + DAY, 'velvet', 1, seq(0.5), false);
  assert.equal(E.missionStatus(t, withBox, T0 + DAY).daily[0].done, true);
});

/* ---------- fan clubs ---------- */
test('fan clubs: join is paid like a gift, gifts add uncapped intimacy, activity shares a daily cap, check-in once a day', () => {
  const s = E.newState(cfg, T0); s.diamonds = 1000;
  assert.throws(() => E.fanCheckin(s, cfg, T0, 'luna'), { code: 'not_member' });
  const j = E.joinFanClub(s, cfg, T0, 'luna');
  assert.equal(j.cost, 99); assert.equal(j.beans, 99);
  assert.equal(s.fans.luna.intimacy, 99, 'the join counts as a 99 💎 gift to her');
  assert.equal(j.fan.level.level, 2);
  assert.throws(() => E.joinFanClub(s, cfg, T0, 'luna'), { code: 'owned' });
  assert.equal(E.missionStatus(s, cfg, T0).daily.find(m => m.id === 'gift1').done, true, 'joining counts as sending a gift');
  const c = E.fanCheckin(s, cfg, T0, 'luna');
  assert.equal(c.intimacy, 10);
  assert.throws(() => E.fanCheckin(s, cfg, T0 + 1000, 'luna'), { code: 'already_claimed' });
  assert.equal(E.missionStatus(s, cfg, T0).daily.find(m => m.id === 'fan1').done, true);
  for (let i = 0; i < 200; i++) E.chatXp(s, cfg, T0, 'luna');
  assert.equal(s.fans.luna.intimacy, 99 + 120, 'check-in + chat stop at the 120 activity cap');
  E.tickWatch(s, cfg, T0, 75, 'luna');
  assert.equal(s.fans.luna.intimacy, 99 + 120, 'watching is capped too');
  E.sendGift(s, cfg, T0, 'heart', 10, 'luna');
  assert.equal(s.fans.luna.intimacy, 99 + 120 + 100, 'gifts are uncapped');
  E.sendGift(s, cfg, T0, 'rose', 1, 'raven');
  assert.equal(s.fans.raven, undefined, 'gifting a creator does not join her club');
  const st = E.fanStatus(s, cfg, T0, 'luna');
  assert.equal(st.lit, true); assert.equal(st.checkedIn, true); assert.equal(st.today, 120);
  assert.equal(E.fanStatus(s, cfg, T0 + DAY, 'luna').lit, false, 'the badge dims on a day with no activity');
  E.tickWatch(s, cfg, T0 + DAY, 75, 'luna');                       // a new day: 1 minute → +2
  assert.equal(E.fanStatus(s, cfg, T0 + DAY, 'luna').today, 2);
  assert.deepEqual(E.summary(s, cfg, T0 + DAY).fans.luna, { intimacy: 99 + 120 + 100 + 2, level: E.fanLevel(321, cfg).level, checkedIn: false, lit: true });
  E.leaveFanClub(s, cfg, T0 + DAY, 'luna');
  assert.equal(E.fanStatus(s, cfg, T0 + DAY, 'luna').member, false);
  assert.throws(() => E.leaveFanClub(s, cfg, T0 + DAY, 'luna'), { code: 'not_member' });
});

test('fan levels follow the curve and stop at the max level', () => {
  assert.equal(E.fanLevel(0, cfg).level, 1);
  assert.equal(E.fanLevel(59, cfg).level, 1);
  assert.equal(E.fanLevel(60, cfg).level, 2);
  const top = E.fanLevel(1e9, cfg);
  assert.equal(top.level, cfg.fanClub.maxLevel); assert.equal(top.pct, 1);
});

test('states saved before missions and fan clubs existed are upgraded by ensure', () => {
  const old = E.newState(cfg, T0); delete old.missions; delete old.fans;
  E.ensure(old, cfg, T0);
  assert.deepEqual(old.fans, {}); assert.equal(old.missions.heat, 0);
  E.sendGift(Object.assign(old, { diamonds: 10 }), cfg, T0, 'rose', 1, 'luna');
});

/* ---------- hourly window + PK ---------- */
test('hour window follows the day offset', () => {
  const w = E.hourWindow(T0 + 25 * 60000, cfg);
  assert.equal(w.startsAt, T0); assert.equal(w.endsAt, T0 + 3600000); assert.equal(w.endsInMs, 35 * 60000);
  const ist = E.mergeConfig(cfg, { dayOffsetMinutes: 330 });
  const w2 = E.hourWindow(T0, ist);
  assert.equal((w2.startsAt + 330 * 60000) % 3600000, 0); assert.ok(w2.startsAt <= T0 && T0 < w2.endsAt);
});

test('PK: the final seconds count double; winners get bonus XP and the MVP a timed badge', () => {
  const endsAt = T0 + 180000;
  assert.equal(E.pkPoints(100, endsAt, T0 + 100000, cfg), 100);
  assert.equal(E.pkPoints(100, endsAt, endsAt - 30000, cfg), 200);
  assert.equal(E.pkPoints(100, endsAt, endsAt - 1, cfg), 200);
  assert.equal(E.pkPoints(100, endsAt, endsAt, cfg), 100, 'the round is over');
  const s = E.newState(cfg, T0);
  const r = E.pkReward(s, cfg, T0, { points: 500, mvp: true });
  assert.equal(r.xp, 50); assert.equal(r.badge, 'bdg_mvp');
  assert.equal(s.inventory.bdg_mvp.exp, T0 + 24 * 3600000);
  assert.equal(E.pkReward(s, cfg, T0, { points: 500 }).badge, null, 'only the MVP gets the badge');
  E.equip(s, cfg, T0, 'badge', 'bdg_mvp');
  E.ensure(s, cfg, T0 + 25 * 3600000);
  assert.equal(s.inventory.bdg_mvp, undefined); assert.equal(s.equipped.badge, null, 'the badge expires and unequips');
});

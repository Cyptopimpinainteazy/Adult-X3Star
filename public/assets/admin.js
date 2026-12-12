/* x3STAR Admin dashboard */
(() => {
'use strict';
const { $, $$, el, esc, fmt, toast, modal, confirmBox, promptBox, bars, guard, router } = window.Dash;
const app = $('#app');
let me = null, Q = {};

function gate(msg) {
  app.innerHTML = `<div class="gate"><form class="panel gate-card" id="lg"><span class="eyebrow">x3STAR</span><h1>Admin</h1>${msg ? `<p class="mute" style="margin:-6px 0 16px">${esc(msg)}</p>` : ''}
    <label class="field"><span>Email</span><input class="inp" name="email" type="email" autocomplete="email" required></label>
    <label class="field" style="margin-top:12px"><span>Password</span><input class="inp" name="password" type="password" autocomplete="current-password" required></label>
    <p class="note" id="lgErr" style="color:var(--red);min-height:18px"></p><button class="btn pri lg" style="width:100%">Sign in</button></form></div>`;
  $('#lg').onsubmit = async (e) => { e.preventDefault(); const f = e.target; try { await X3API.post('/api/auth/login', { email: f.email.value, password: f.password.value }); boot(); } catch (ex) { $('#lgErr').textContent = ex.message; } };
}
async function boot() {
  try { me = (await X3API.get('/api/me')).user; } catch { me = null; }
  if (!me) return gate();
  if (me.role !== 'admin') return gate('This account does not have admin access.');
  shell();
}
async function refreshCounts() {
  try { const o = await X3API.get('/api/admin/overview'); Q = o.queues; ['applications', 'uploads', 'payouts', 'reports'].forEach(k => { const n = $(`[data-cnt="${k}"]`); if (n) { n.textContent = Q[k] || ''; n.hidden = !Q[k]; } }); return o; } catch { return null; }
}
function shell() {
  const nav = [['overview', 'Overview'], ['applications', 'Applications', 'applications'], ['users', 'Users'], ['creators', 'Creators'], ['employer-jobs', 'Employer directory'], ['moderation', 'Moderation', 'uploads'], ['payouts', 'Payouts', 'payouts'], ['reports', 'Reports', 'reports'], ['affiliates', 'Affiliates'], ['pageviews', 'Page views'], ['growth', 'Growth'], ['traffic', 'Traffic'], ['partners', 'Partners'], ['economy', 'Economy'], ['ledger', 'Ledger'], ['audit', 'Audit log']];
  app.innerHTML = `<div class="shell"><aside class="side" id="side"><div class="brand">x3<span>STAR</span><small>Admin</small></div>
    ${nav.map(([k, l, c]) => `<a class="nav" href="#${k}" data-v="${k}">${l}${c ? `<span class="cnt" data-cnt="${c}" hidden></span>` : ''}</a>`).join('')}
    <div class="foot"><span>${esc(me.name)} · admin</span><a href="/" target="_blank" rel="noopener">Open fan app ↗</a><a href="/studio" target="_blank" rel="noopener">Creator Studio ↗</a><button class="btn sm" id="out">Sign out</button></div></aside>
    <button class="btn burger" id="burger" aria-label="Menu">☰</button><main class="main" id="main"></main></div>`;
  $('#out').onclick = async () => { await X3API.post('/api/auth/logout'); location.href = '/'; };
  $('#burger').onclick = () => $('#side').classList.toggle('open');
  router({ overview, applications, users, creators, 'employer-jobs': employerDirectory, moderation, payouts, reports, affiliates, pageviews, growth, traffic, partners, economy, ledger, audit }, 'overview');
  refreshCounts(); setInterval(refreshCounts, 30000);
}
const main = () => $('#main');
const head = (title, sub, actions = '') => `<div class="ph"><div><span class="eyebrow">x3STAR admin</span><h1>${title}</h1>${sub ? `<p>${sub}</p>` : ''}</div><div class="row">${actions}</div></div>`;
const tabs = (id, list, cur) => `<div class="tabs" id="${id}">${list.map(([k, l]) => `<button data-t="${k}" class="${k === cur ? 'on' : ''}">${l}</button>`).join('')}</div>`;
const wireTabs = (id, fn) => $$(`#${id} button`).forEach(b => b.onclick = () => fn(b.dataset.t));

/* ---------------- overview ---------------- */
async function overview() {
  main().innerHTML = head('Tonight on the <em>floor</em>', 'Live platform health, money and the queues that need you.');
  const o = await refreshCounts(); if (!o) return;
  const c = o.counts, m = o.money, q = o.queues, s = o.series;
  const days = (i) => new Date(Date.now() - (13 - i) * 864e5).toISOString().slice(5, 10);
  main().innerHTML = head('Tonight on the <em>floor</em>', 'Live platform health, money and the queues that need you.', '<button class="btn" id="rf">Refresh</button>') + `
    <div class="grid g5">${[['Users', c.users, `${c.online24h} active · 24h`], ['Creators', c.creators, `${c.live} live now`], ['Revenue · 7d', fmt.usd(m.revenue7d), m.testRevenue7d ? `+ ${fmt.usd(m.testRevenue7d)} test` : 'live payments'], ['Diamonds gifted · 7d', fmt.k(m.diamondsGifted7d), `${fmt.k(m.diamondsGifted24h)} today`], ['Beans owed', fmt.k(m.beansOutstanding), `${fmt.usd(m.beansOutstandingUsd)} liability`]].map(([k, v, sub]) => `<div class="panel kpi"><small>${k}</small><b>${typeof v === 'number' ? fmt.num(v) : v}</b><span>${sub}</span></div>`).join('')}</div>
    <div class="grid g5" style="margin-top:16px">${[['Applications', q.applications, 'applications'], ['Uploads to review', q.uploads, 'moderation'], ['KYC pending', q.kyc, 'creators'], ['Payouts', q.payouts, 'payouts'], ['Open reports', q.reports, 'reports']].map(([k, v, href]) => `<a class="panel kpi ${v ? 'alert' : ''}" href="#${href}"><small>${k}</small><b>${fmt.num(v)}</b><span>${v ? 'Needs review →' : 'All clear'}</span></a>`).join('')}</div>
    <div class="grid g3" style="margin-top:16px">
      <div class="panel pad"><h3 class="t">Signups <small>14d</small></h3>${bars(s.signups, (v, i) => `${days(i)} · ${v}`, 'blue')}</div>
      <div class="panel pad"><h3 class="t">Diamonds gifted <small>14d</small></h3>${bars(s.gifts, (v, i) => `${days(i)} · ${fmt.num(v)}`)}</div>
      <div class="panel pad"><h3 class="t">Revenue <small>14d · incl. test</small></h3>${bars(s.revenue, (v, i) => `${days(i)} · ${fmt.usd(v)}`, 'green')}</div>
    </div>
    <div class="grid g2" style="margin-top:16px">
      <div class="panel pad"><h3 class="t">Top creators <small>7d diamonds</small></h3><ul class="list">${o.topCreators.map(x => `<li><span>${esc(x.name)} <span class="dim">· ${x.gifters} gifters</span></span><b>${fmt.num(x.diamonds)}</b></li>`).join('') || '<li class="dim">No gifts yet</li>'}</ul></div>
      <div class="panel pad"><h3 class="t">Top gifters <small>7d diamonds</small></h3><ul class="list">${o.topGifters.map(x => `<li><span>${esc(x.name)}</span><b>${fmt.num(x.diamonds)}</b></li>`).join('') || '<li class="dim">No gifts yet</li>'}</ul></div>
    </div>`;
  $('#rf').onclick = overview;
}

/* ---------------- applications ---------------- */
let appTab = 'pending';
async function applications() {
  const { rows } = await X3API.get('/api/admin/applications?status=' + appTab);
  main().innerHTML = head('Creator <em>applications</em>', 'Approving creates (or upgrades) the account and a creator profile with KYC pending.') + tabs('aTabs', [['pending', 'Pending'], ['approved', 'Approved'], ['rejected', 'Rejected']], appTab) +
    (rows.length ? `<div class="grid g2">${rows.map(a => `<div class="panel pad"><div class="row" style="justify-content:space-between"><b style="font:500 22px var(--serif)">${esc(a.data.stage || '—')}</b><span class="tag ${a.status}">${a.status}</span></div>
      <ul class="list"><li><span>Email</span><b>${esc(a.email)}</b></li><li><span>Type</span><b>${esc(a.kind)}</b></li>${a.data.state ? `<li><span>State</span><b>${esc(a.data.state)}</b></li>` : ''}${a.data.landingPath ? `<li><span>Entry page</span><b>${esc(a.data.landingPath)}</b></li>` : ''}<li><span>Niche</span><b>${esc(a.data.niche || '—')}</b></li><li><span>Hours / week</span><b>${esc(a.data.hours ?? '—')}</b></li><li><span>Platforms</span><b>${esc((a.data.sites || []).join(', ') || '—')}</b></li>${a.data.agentCode ? `<li><span>Agent code</span><b>${esc(a.data.agentCode)}</b></li>` : ''}<li><span>Campaign</span><b>${esc(Object.entries(a.data.campaign || {}).filter(([k]) => k !== 'first_seen').map(([k, v]) => k + '=' + v).join(' ') || 'direct')}</b></li><li><span>Applied</span><b>${fmt.ago(a.created_at)}</b></li></ul>
      ${a.data.note ? `<p class="mute" style="font-size:13px">“${esc(a.data.note)}”</p>` : ''}<div class="row" style="margin-bottom:12px"><a class="btn sm" href="mailto:${esc(encodeURIComponent(a.email))}">Reply by email</a><span class="note">Opens your email app.</span></div>${a.status === 'pending' ? `<div class="row"><button class="btn grn" data-ok="${a.id}">Approve</button><button class="btn red" data-no="${a.id}">Reject</button></div>` : ''}</div>`).join('')}</div>` : '<div class="panel empty">No applications here.</div>');
  wireTabs('aTabs', (t) => { appTab = t; applications(); });
  $$('[data-ok]').forEach(b => b.onclick = async () => {
    const r = await guard(() => X3API.post('/api/admin/applications/' + b.dataset.ok, { status: 'approved' }), 'Approved');
    if (r.tempPassword) { const m = modal(`<h3>Account created</h3><p class="mute" style="margin:0">Send these sign-in details to the creator securely. The password is shown only once.</p><div class="panel pad mono" style="font-size:13px">Temporary password: <b>${esc(r.tempPassword)}</b><br>Creator profile: <b>${esc(r.creatorId || '—')}</b></div><button class="btn pri" data-x>Done</button>`); $('[data-x]', m.root).onclick = m.close; }
    applications(); refreshCounts();
  });
  $$('[data-no]').forEach(b => b.onclick = async () => { if (await confirmBox('Reject application?', 'The applicant can apply again later.', 'Reject', true)) { await guard(() => X3API.post('/api/admin/applications/' + b.dataset.no, { status: 'rejected' }), 'Rejected'); applications(); refreshCounts(); } });
}

/* ---------------- users ---------------- */
let uq = '', urole = '';
async function users() {
  const { rows } = await X3API.get(`/api/admin/users?q=${encodeURIComponent(uq)}&role=${urole}`);
  main().innerHTML = head('Users', `${rows.length} shown`) + `<div class="row" style="margin-bottom:14px"><input class="inp" id="uq" placeholder="Search email or username" value="${esc(uq)}" style="max-width:320px"><select class="inp" id="ur" style="max-width:160px"><option value="">All roles</option>${['fan', 'creator', 'agent', 'admin'].map(r => `<option ${r === urole ? 'selected' : ''}>${r}</option>`).join('')}</select></div>
    <div class="panel tbl-wrap"><table class="tbl"><thead><tr><th>User</th><th>Role</th><th class="r">Level</th><th class="r">VIP</th><th class="r">💎</th><th class="r">Gifted</th><th class="r">Spent</th><th>Last seen</th><th></th></tr></thead><tbody>${rows.map(u => `<tr><td><b>${esc(u.name)}</b> ${u.demo ? '<span class="tag demo">demo</span>' : ''} ${u.banned ? '<span class="tag banned">banned</span>' : ''}<div class="note">${esc(u.email)}</div></td>
      <td><select class="inp" data-role="${u.id}" style="height:32px;width:110px">${['fan', 'creator', 'agent', 'admin'].map(r => `<option ${r === u.role ? 'selected' : ''}>${r}</option>`).join('')}</select></td>
      <td class="r num">${u.level}</td><td class="r num">${u.vip || '—'}</td><td class="r num">${fmt.num(u.diamonds)}</td><td class="r num">${fmt.num(u.gifted)}</td><td class="r num">${fmt.usd(u.spentUsd)}</td><td class="dim">${fmt.ago(u.lastSeen)}</td>
      <td class="r"><div class="row" style="justify-content:flex-end"><button class="btn sm" data-grant="${u.id}">Grant</button><button class="btn sm ${u.banned ? '' : 'red'}" data-ban="${u.id}" data-b="${u.banned ? 1 : 0}">${u.banned ? 'Unban' : 'Ban'}</button></div></td></tr>`).join('') || '<tr><td colspan="9" class="empty">No users match.</td></tr>'}</tbody></table></div>`;
  let t; $('#uq').oninput = (e) => { clearTimeout(t); t = setTimeout(() => { uq = e.target.value; users(); }, 350); };
  $('#ur').onchange = (e) => { urole = e.target.value; users(); };
  $$('[data-role]').forEach(s => s.onchange = () => guard(() => X3API.post('/api/admin/users/' + s.dataset.role, { role: s.value }), 'Role updated'));
  $$('[data-ban]').forEach(b => b.onclick = async () => { const ban = b.dataset.b !== '1'; if (!ban || await confirmBox('Ban this user?', 'They are signed out everywhere and cannot sign in.', 'Ban', true)) { await guard(() => X3API.post('/api/admin/users/' + b.dataset.ban, { banned: ban }), ban ? 'Banned' : 'Unbanned'); users(); } });
  $$('[data-grant]').forEach(b => b.onclick = async () => {
    const v = await promptBox('Grant to user', [{ name: 'diamonds', label: 'Diamonds (negative to remove)', type: 'number', value: 100 }, { name: 'item', label: 'Item id (optional, e.g. frm_halo)', value: '' }, { name: 'reason', label: 'Reason (audit log)', value: 'Support credit' }], 'Grant');
    if (!v) return; const body = { reason: v.reason }; if (Number(v.diamonds)) body.grantDiamonds = Number(v.diamonds); if (v.item.trim()) body.grantItem = v.item.trim();
    await guard(() => X3API.post('/api/admin/users/' + b.dataset.grant, body), 'Granted'); users();
  });
}

/* ---------------- creators ---------------- */
async function creators() {
  const { rows } = await X3API.get('/api/admin/creators');
  main().innerHTML = head('Creators', 'Approve KYC before a creator can go live or cash out.') + `<div class="panel tbl-wrap"><table class="tbl"><thead><tr><th>Creator</th><th>Status</th><th>KYC</th><th>Live</th><th>Featured</th><th class="r">Base viewers</th><th class="r">Beans</th><th class="r">Beans · 30d</th><th></th></tr></thead><tbody>${rows.map(c => `<tr><td><b>${esc(c.name)}</b> <span class="mono dim">$${esc(c.ticker)}</span> ${c.demo ? '<span class="tag demo">demo</span>' : ''}<div class="note">${esc(c.email || 'no account')} · ${esc(c.niche)}</div></td>
    <td><select class="inp" data-f="status" data-id="${esc(c.id)}" style="height:32px;width:120px">${['pending', 'approved', 'suspended'].map(s => `<option ${s === c.status ? 'selected' : ''}>${s}</option>`).join('')}</select></td>
    <td><select class="inp" data-f="kyc" data-id="${esc(c.id)}" style="height:32px;width:110px">${['pending', 'verified', 'rejected'].map(s => `<option ${s === c.kyc ? 'selected' : ''}>${s}</option>`).join('')}</select></td>
    <td><button class="switch ${c.live ? 'on' : ''}" data-tg="live" data-id="${esc(c.id)}" aria-label="Live"></button></td><td><button class="switch ${c.featured ? 'on' : ''}" data-tg="featured" data-id="${esc(c.id)}" aria-label="Featured"></button></td>
    <td class="r"><input class="inp" type="number" min="0" value="${c.baseViewers}" data-bv="${esc(c.id)}" style="height:32px;width:100px;text-align:right"></td><td class="r num">${fmt.num(c.beans)}</td><td class="r num">${fmt.num(c.beans30d)}</td>
    <td class="r"><a class="btn sm" href="/studio?as=${encodeURIComponent(c.id)}" target="_blank" rel="noopener">Studio</a></td></tr>`).join('')}</tbody></table></div>`;
  $$('[data-f]').forEach(s => s.onchange = () => guard(() => X3API.post('/api/admin/creators/' + s.dataset.id, { [s.dataset.f]: s.value }), 'Updated').then(refreshCounts));
  $$('[data-tg]').forEach(b => b.onclick = async () => { const on = !b.classList.contains('on'); await guard(() => X3API.post('/api/admin/creators/' + b.dataset.id, { [b.dataset.tg]: on }), 'Updated'); b.classList.toggle('on', on); });
  $$('[data-bv]').forEach(i => i.onchange = () => guard(() => X3API.post('/api/admin/creators/' + i.dataset.bv, { baseViewers: Number(i.value) }), 'Updated'));
}

/* ---------------- moderation ---------------- */
let modTab = 'pending';
async function moderation() {
  const { rows } = await X3API.get('/api/admin/uploads?status=' + modTab);
  main().innerHTML = head('Content <em>moderation</em>', 'Nothing a creator uploads is public until it is approved here. Check age, consent and identity match against KYC.', modTab === 'pending' && rows.length ? '<button class="btn grn" id="allOk">Approve all shown</button>' : '') + tabs('mTabs', [['pending', 'Pending'], ['approved', 'Approved'], ['rejected', 'Rejected']], modTab) +
    (rows.length ? `<div class="media-grid">${rows.map(u => `<div class="panel mcard"><div class="mv">${u.type === 'video' ? `<video src="${esc(u.url)}" muted playsinline controls preload="metadata"></video>` : `<img src="${esc(u.url)}" alt="" loading="lazy">`}<span class="tag ${u.status}">${u.status}</span><span class="tag kind">${esc(u.kind)}</span></div>
      <div class="mb"><span><b>${esc(u.owner)}</b>${u.creatorId ? ` · ${esc(u.creatorId)}` : ''}</span><span class="dim">${fmt.bytes(u.size)} · ${fmt.ago(u.at)}</span>${u.caption ? `<span>“${esc(u.caption)}”</span>` : ''}${u.reason ? `<span style="color:var(--red)">${esc(u.reason)}</span>` : ''}
      <div class="row">${u.status !== 'approved' ? `<button class="btn sm grn" data-ok="${u.id}">Approve</button>` : ''}${u.status !== 'rejected' ? `<button class="btn sm red" data-no="${u.id}">Reject</button>` : ''}<button class="btn sm" data-del="${u.id}">Delete</button></div></div></div>`).join('')}</div>` : '<div class="panel empty">Queue is empty.</div>');
  wireTabs('mTabs', (t) => { modTab = t; moderation(); });
  const act = async (id, body, msg) => { await guard(() => X3API.post('/api/admin/uploads/' + id, body), msg); moderation(); refreshCounts(); };
  $$('[data-ok]').forEach(b => b.onclick = () => act(b.dataset.ok, { status: 'approved' }, 'Approved'));
  $$('[data-no]').forEach(b => b.onclick = async () => { const v = await promptBox('Reject upload', [{ name: 'reason', label: 'Reason shown to the creator', type: 'select', value: 'Does not meet content guidelines', options: ['Does not meet content guidelines', 'Face does not match verified ID', 'Third party visible without release', 'Watermark / reposted content', 'Low quality'] }], 'Reject'); if (v) act(b.dataset.no, { status: 'rejected', reason: v.reason }, 'Rejected'); });
  $$('[data-del]').forEach(b => b.onclick = async () => { if (await confirmBox('Delete permanently?', 'The file is removed from disk.', 'Delete', true)) act(b.dataset.del, { delete: true }, 'Deleted'); });
  const all = $('#allOk'); if (all) all.onclick = async () => { if (await confirmBox(`Approve ${rows.length} uploads?`, 'Only do this after reviewing each one.', 'Approve all')) { for (const u of rows) await X3API.post('/api/admin/uploads/' + u.id, { status: 'approved' }); toast('Approved', 'ok'); moderation(); refreshCounts(); } };
}

/* ---------------- payouts ---------------- */
let poTab = 'pending';
async function payouts() {
  const { rows } = await X3API.get('/api/admin/payouts?status=' + poTab);
  main().innerHTML = head('Payouts', 'Approve, then mark paid once the transfer is sent. Rejecting returns the beans to the creator.') + tabs('pTabs', [['pending', 'Pending'], ['approved', 'Approved'], ['paid', 'Paid'], ['rejected', 'Rejected']], poTab) +
    `<div class="panel tbl-wrap"><table class="tbl"><thead><tr><th>Requested</th><th>Payee</th><th class="r">Beans</th><th class="r">USD</th><th>Method</th><th>Note</th><th></th></tr></thead><tbody>${rows.map(p => `<tr><td>${fmt.date(p.created_at)}</td><td><b>${esc(p.creator || p.agent || '—')}</b><div class="note">${p.creator ? 'creator' : 'agent'}</div></td><td class="r num">${fmt.num(p.beans)}</td><td class="r num">${fmt.usd(p.usd)}</td><td class="mono" style="font-size:12px">${esc(p.method)}</td><td class="dim">${esc(p.note)}</td>
      <td class="r"><div class="row" style="justify-content:flex-end">${p.status === 'pending' ? `<button class="btn sm" data-s="approved" data-id="${p.id}">Approve</button>` : ''}${['pending', 'approved'].includes(p.status) ? `<button class="btn sm grn" data-s="paid" data-id="${p.id}">Mark paid</button><button class="btn sm red" data-s="rejected" data-id="${p.id}">Reject</button>` : ''}</div></td></tr>`).join('') || '<tr><td colspan="7" class="empty">Nothing here.</td></tr>'}</tbody></table></div>`;
  wireTabs('pTabs', (t) => { poTab = t; payouts(); });
  $$('[data-s]').forEach(b => b.onclick = async () => { const v = await promptBox(`Mark ${b.dataset.s}`, [{ name: 'note', label: b.dataset.s === 'paid' ? 'Transaction reference' : 'Note', value: '' }], 'Confirm'); if (!v) return; await guard(() => X3API.post('/api/admin/payouts/' + b.dataset.id, { status: b.dataset.s, note: v.note }), 'Updated'); payouts(); refreshCounts(); });
}

/* ---------------- reports ---------------- */
let rTab = 'open';
async function reports() {
  const { rows } = await X3API.get('/api/admin/reports?status=' + rTab);
  main().innerHTML = head('Reports') + tabs('rTabs', [['open', 'Open'], ['resolved', 'Resolved'], ['dismissed', 'Dismissed']], rTab) +
    `<div class="panel tbl-wrap"><table class="tbl"><thead><tr><th>When</th><th>Reporter</th><th>Target</th><th>Reason</th><th></th></tr></thead><tbody>${rows.map(r => `<tr><td>${fmt.date(r.created_at)}</td><td>${esc(r.reporter || '—')}</td><td><span class="tag">${esc(r.target_type)}</span> <span class="mono">${esc(r.target_id)}</span></td><td>${esc(r.reason)}</td><td class="r">${r.status === 'open' ? `<div class="row" style="justify-content:flex-end"><button class="btn sm grn" data-s="resolved" data-id="${r.id}">Resolve</button><button class="btn sm" data-s="dismissed" data-id="${r.id}">Dismiss</button></div>` : `<span class="tag ${r.status}">${r.status}</span>`}</td></tr>`).join('') || '<tr><td colspan="5" class="empty">No reports.</td></tr>'}</tbody></table></div>`;
  wireTabs('rTabs', (t) => { rTab = t; reports(); });
  $$('[data-s]').forEach(b => b.onclick = async () => { await guard(() => X3API.post('/api/admin/reports/' + b.dataset.id, { status: b.dataset.s }), 'Updated'); reports(); refreshCounts(); });
}

/* ---------------- affiliates: rankings, partners, links, stats ---------------- */
let affDays = 30, affSort = 'earnings';
const PAYOUT_LABEL = { revshare: 'Revenue share', per_join: 'Per join', per_spender: 'Per spender', hybrid_join: 'Per join + revshare', hybrid_spender: 'Per spender + revshare', commission: 'Commission on sales', flat: 'Flat fee', unknown: 'Not set' };
const SLOT_LABEL = { footer: 'Footer · More live cams', apply: 'Creator apply page', 'ad:728x90': 'Ad · 728×90 banner', 'ad:300x600': 'Ad · 300×600 tower', 'ad:970x250': 'Ad · 970×250 billboard', none: 'Not placed (link only)' };
const money = (n) => '$' + (Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const statusTag = (s) => `<span class="tag ${s === 'active' ? 'live' : s}">${esc(s)}</span>`;
function spark(clicks, earnings) {
  const max = Math.max(1, ...clicks), w = 96, h = 28, n = clicks.length, bw = w / n;
  const emax = Math.max(0.01, ...earnings);
  const line = earnings.map((e, i) => `${(i + 0.5) * bw},${h - 2 - (e / emax) * (h - 4)}`).join(' ');
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true">${clicks.map((c, i) => `<rect x="${i * bw + 0.5}" y="${h - (c / max) * h}" width="${Math.max(1, bw - 1)}" height="${(c / max) * h}" fill="rgba(90,184,255,.45)"/>`).join('')}${earnings.some(e => e > 0) ? `<polyline points="${line}" fill="none" stroke="var(--green)" stroke-width="1.5"/>` : ''}</svg>`;
}
async function affiliates() {
  const [rk, reg] = await Promise.all([X3API.get('/api/admin/affiliates/rankings?days=' + affDays), X3API.get('/api/admin/affiliates')]);
  const cols = [['rank', '#'], ['name', 'Partner'], ['clicks', 'Clicks'], ['unique', 'Unique'], ['joins', 'Sign-ups'], ['joinRate', 'Join rate'], ['conversions', 'Spenders / orders'], ['earnings', 'Earnings'], ['epc', 'EPC'], ['perJoin', '$ / sign-up']];
  const rows = rk.partners.slice().sort((a, b) => affSort === 'name' ? a.name.localeCompare(b.name) : affSort === 'rank' ? a.rank - b.rank : (b[affSort] || 0) - (a[affSort] || 0));
  const best = rk.partners.filter(p => p.clicks >= 20 && p.earnings > 0).sort((a, b) => b.epc - a.epc)[0];
  main().innerHTML = head('Affiliate <em>rankings</em>', 'Every partner you promote, ranked. Clicks come from x3STAR\'s own click log; sign-ups, spenders and earnings come from what each partner reports. Enter them per day or import the partner\'s CSV under Manage.', '<button class="btn pri" id="affAdd">Add partner</button>') +
    tabs('affDays', [['7', '7 days'], ['30', '30 days'], ['90', '90 days'], ['365', '12 months']], String(affDays)) + `
    <div class="grid g3" style="grid-template-columns:repeat(4,1fr)">
      <div class="panel kpi"><small>Earnings · ${affDays}d</small><b>${money(rk.totals.earnings)}</b><span>${fmt.num(rk.totals.conversions)} spenders / orders</span></div>
      <div class="panel kpi"><small>Partner clicks</small><b>${fmt.num(rk.totals.clicks)}</b><span>${fmt.num(rk.totals.joins)} sign-ups</span></div>
      <div class="panel kpi"><small>Earnings per click</small><b>${money(rk.totals.epc)}</b><span>all partners</span></div>
      <div class="panel kpi"><small>Best EPC</small><b>${best ? esc(best.name) : '—'}</b><span>${best ? money(best.epc) + ' per click' : 'needs 20+ clicks and reported earnings'}</span></div>
    </div>
    <div class="panel tbl-wrap" style="margin-top:16px"><table class="tbl"><thead><tr>${cols.map(([k, l]) => `<th class="${k === 'name' ? '' : 'r'}" data-sort="${k}" style="cursor:pointer;${affSort === k ? 'color:var(--pink-2)' : ''}">${l}${affSort === k ? ' ↓' : ''}</th>`).join('')}<th>Clicks / earnings</th><th></th></tr></thead><tbody>
      ${rows.map(p => `<tr>
        <td class="r"><b style="font:500 20px var(--serif)">${p.rank}</b></td>
        <td style="min-width:230px"><button class="pv-link" data-manage="${esc(p.id)}" style="all:unset;cursor:pointer;font-weight:700">${esc(p.name)}</button> ${statusTag(p.status)}<div class="dim" title="${esc(p.program || '')}" style="font-size:11px;margin-top:3px;max-width:280px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(p.program || PAYOUT_LABEL[p.payout] || '')}</div></td>
        <td class="r">${fmt.num(p.clicks)}</td><td class="r">${fmt.num(p.unique)}</td><td class="r">${fmt.num(p.joins)}</td><td class="r">${p.clicks ? p.joinRate + '%' : '—'}</td>
        <td class="r">${fmt.num(p.conversions)}</td><td class="r"><b>${money(p.earnings)}</b>${p.reportedDays ? `<div class="dim" style="font-size:10.5px">${p.reportedDays} day${p.reportedDays === 1 ? '' : 's'} reported</div>` : '<div class="dim" style="font-size:10.5px">nothing reported</div>'}</td>
        <td class="r">${p.clicks ? money(p.epc) : '—'}</td><td class="r">${p.joins ? money(p.perJoin) : '—'}</td>
        <td>${spark(p.series.clicks, p.series.earnings)}</td>
        <td class="r"><div style="display:flex;flex-direction:column;gap:6px;align-items:flex-end">${p.dashboardUrl ? `<a class="btn sm" href="${esc(p.dashboardUrl)}" target="_blank" rel="noopener noreferrer">Stats ↗</a>` : ''}<button class="btn sm" data-manage="${esc(p.id)}">Manage</button></div></td></tr>`).join('')}
    </tbody></table></div>
    <p class="note" style="margin-top:10px">EPC = earnings ÷ clicks — the fairest way to compare partners that pay differently. Blue bars are daily clicks, the green line is daily earnings. Pending, paused and rejected partners show no links on the site.</p>`;
  wireTabs('affDays', (d) => { affDays = Number(d); affiliates(); });
  $$('[data-sort]').forEach(th => th.onclick = () => { affSort = th.dataset.sort; affiliates(); });
  $$('[data-manage]').forEach(b => b.onclick = () => managePartner(reg, b.dataset.manage));
  $('#affAdd').onclick = () => editPartner(reg, null);
}
function partnerForm(reg, p) {
  const opt = (list, cur, labels) => list.map(v => `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(labels ? labels[v] || v : v)}</option>`).join('');
  return `<div class="grid g2" style="gap:12px">
    ${p ? '' : '<label class="field"><span>Code (2–8 letters/digits)</span><input class="inp mono" name="id" maxlength="8" placeholder="e.g. SM"></label>'}
    <label class="field"><span>Name</span><input class="inp" name="name" maxlength="60" value="${esc(p ? p.name : '')}"></label>
    <label class="field"><span>Status</span><select class="inp" name="status">${opt(reg.statuses, p ? p.status : 'pending')}</select></label>
    <label class="field"><span>Type</span><select class="inp" name="kind">${opt(reg.kinds, p ? p.kind : 'cam', { cam: 'Cam network', shop: 'Shop / products', other: 'Other' })}</select></label>
    <label class="field"><span>Payout plan</span><select class="inp" name="payout">${opt(reg.payouts, p ? p.payout : 'unknown', PAYOUT_LABEL)}</select></label>
    <label class="field"><span>Revenue share / commission %</span><input class="inp" type="number" step="any" min="0" max="100" name="revshare_pct" value="${esc(p ? p.revshare_pct : 0)}"></label>
    <label class="field"><span>$ per join</span><input class="inp" type="number" step="any" min="0" name="per_join_usd" value="${esc(p ? p.per_join_usd : 0)}"></label>
    <label class="field"><span>$ per spender</span><input class="inp" type="number" step="any" min="0" name="per_spender_usd" value="${esc(p ? p.per_spender_usd : 0)}"></label>
    <label class="field"><span>Affiliate ID / campaign</span><input class="inp mono" name="affiliate_id" maxlength="80" value="${esc(p ? p.affiliate_id : '')}"></label>
    <label class="field"><span>Website</span><input class="inp" name="website" placeholder="https://" value="${esc(p ? p.website : '')}"></label>
    <label class="field"><span>Partner stats dashboard</span><input class="inp" name="dashboard_url" placeholder="https://" value="${esc(p ? p.dashboard_url : '')}"></label>
    <label class="field" style="grid-column:1/-1"><span>Program (as the partner describes it)</span><input class="inp" name="program" maxlength="300" value="${esc(p ? p.program : '')}"></label>
    <label class="field" style="grid-column:1/-1"><span>Notes</span><textarea class="inp" name="notes" maxlength="2000">${esc(p ? p.notes : '')}</textarea></label></div>`;
}
const formData = (root) => Object.fromEntries($$('[name]', root).map(i => [i.name, i.type === 'number' ? Number(i.value || 0) : i.value]));
function editPartner(reg, p) {
  const m = modal(`<h3>${p ? 'Edit ' + esc(p.name) : 'Add affiliate partner'}</h3>${partnerForm(reg, p)}<div class="row" style="justify-content:flex-end;margin-top:14px"><button class="btn" data-n>Cancel</button><button class="btn pri" data-y>${p ? 'Save' : 'Add partner'}</button></div>`);
  m.root.style.width = 'min(760px, calc(100vw - 32px))';
  $('[data-n]', m.root).onclick = m.close;
  $('[data-y]', m.root).onclick = async () => {
    const body = formData(m.root);
    await guard(() => p ? X3API.put('/api/admin/affiliates/' + p.id, body) : X3API.post('/api/admin/affiliates', body), p ? 'Partner saved' : 'Partner added');
    m.close(); affiliates();
  };
}
async function managePartner(reg, id) {
  const fresh = await X3API.get('/api/admin/affiliates'); Object.assign(reg, fresh);
  const p = reg.partners.find(x => x.id === id); if (!p) return;
  const { rows } = await X3API.get('/api/admin/affiliates/' + id + '/stats');
  const m = modal(`<div class="row" style="justify-content:space-between"><h3 style="margin:0">${esc(p.name)} ${statusTag(p.status)}</h3><div class="row"><button class="btn sm" data-edit>Edit details</button>${p.builtin ? '' : '<button class="btn sm red" data-del>Delete</button>'}</div></div>
    <p class="note" style="margin:6px 0 14px">${esc(p.program || PAYOUT_LABEL[p.payout])}${p.affiliate_id ? ` · ID <span class="mono">${esc(p.affiliate_id)}</span>` : ''}${p.notes ? '<br>' + esc(p.notes) : ''}</p>
    ${p.id === 'CB' ? '<p class="note">Chaturbate links and placements are set up in <a href="#partners" style="color:var(--pink-2)">Partners</a>. Links added here are extra.</p>' : ''}
    <h4 style="margin:10px 0 8px">Links on the site</h4>
    <div class="tbl-wrap"><table class="tbl"><thead><tr><th>On</th><th>Text</th><th>Where</th><th>URL</th><th class="r">Clicks · 30d</th><th></th></tr></thead><tbody>
      ${p.links.map(l => `<tr data-l="${l.id}"><td><button class="switch ${l.active ? 'on' : ''}" data-lon aria-label="Link on"></button></td><td>${esc(l.label)}${l.sub ? `<div class="dim" style="font-size:11px">${esc(l.sub)}</div>` : ''}</td><td>${esc(SLOT_LABEL[l.slot] || l.slot)}</td><td style="max-width:240px"><span class="mono dim" style="font-size:11px;word-break:break-all">${esc(l.url)}</span></td><td class="r">${fmt.num(l.clicks30d)}</td><td class="r"><button class="btn sm" data-ldel>Remove</button></td></tr>`).join('') || '<tr><td colspan="6" class="empty">No links yet.</td></tr>'}
    </tbody></table></div>
    <div class="grid g2" style="gap:10px;margin-top:10px" id="newLink">
      <input class="inp" name="label" placeholder="Link text, e.g. Shop realistic dolls" maxlength="120">
      <select class="inp" name="slot">${reg.slots.map(s => `<option value="${s}">${esc(SLOT_LABEL[s])}</option>`).join('')}</select>
      <input class="inp mono" name="url" placeholder="https://… your affiliate link (optional {placement} {source} {campaign})" style="grid-column:1/-1">
      <input class="inp" name="sub" placeholder="Subtitle (ads only, optional)" maxlength="120"><button class="btn pri" data-ladd>Add link</button>
    </div>
    ${p.status !== 'active' ? `<p class="note" style="margin-top:8px">This partner is <b>${esc(p.status)}</b>, so its links stay hidden on the site until you set it to active.</p>` : ''}
    <h4 style="margin:22px 0 8px">Reported results</h4>
    <div class="grid g2" style="gap:10px;grid-template-columns:repeat(5,1fr)" id="newStat">
      <label class="field"><span>Day</span><input class="inp" type="date" name="day" value="${new Date().toISOString().slice(0, 10)}"></label>
      <label class="field"><span>Sign-ups</span><input class="inp" type="number" min="0" name="joins" value="0"></label>
      <label class="field"><span>${p.kind === 'shop' ? 'Orders' : 'Spenders'}</span><input class="inp" type="number" min="0" name="conversions" value="0"></label>
      <label class="field"><span>${p.kind === 'shop' ? 'Sales $' : 'Revenue $'}</span><input class="inp" type="number" step="any" min="0" name="sales" value="0"></label>
      <label class="field"><span>Your earnings $</span><input class="inp" type="number" step="any" min="0" name="earnings" value="0"></label>
    </div>
    <div class="row" style="margin-top:10px"><button class="btn pri" data-sadd>Save day</button><label class="btn" style="cursor:pointer">Import CSV<input type="file" accept=".csv,text/csv,text/plain" data-csv hidden></label><span class="note">CSV columns: date, earnings (required), plus any of signups/joins, spenders/orders, revenue/sales.</span></div>
    <div class="tbl-wrap" style="max-height:240px;overflow:auto;margin-top:10px"><table class="tbl"><thead><tr><th>Day</th><th class="r">Sign-ups</th><th class="r">${p.kind === 'shop' ? 'Orders' : 'Spenders'}</th><th class="r">${p.kind === 'shop' ? 'Sales' : 'Revenue'}</th><th class="r">Earnings</th><th>Source</th><th></th></tr></thead><tbody>
      ${rows.map(r => `<tr><td class="mono">${esc(r.day)}</td><td class="r">${fmt.num(r.joins)}</td><td class="r">${fmt.num(r.conversions)}</td><td class="r">${money(r.sales)}</td><td class="r"><b>${money(r.earnings)}</b></td><td><span class="tag">${esc(r.source)}</span></td><td class="r"><button class="btn sm" data-sdel="${esc(r.day)}">Delete</button></td></tr>`).join('') || '<tr><td colspan="7" class="empty">Nothing reported yet.</td></tr>'}
    </tbody></table></div>
    <div class="row" style="justify-content:flex-end;margin-top:14px"><button class="btn" data-n>Close</button></div>`);
  m.root.style.width = 'min(900px, calc(100vw - 32px))'; m.root.style.maxHeight = 'calc(100vh - 40px)'; m.root.style.overflow = 'auto';
  const reopen = () => { m.close(); managePartner(reg, id); };
  $('[data-n]', m.root).onclick = () => { m.close(); affiliates(); };
  $('[data-edit]', m.root).onclick = () => { m.close(); editPartner(reg, p); };
  const del = $('[data-del]', m.root); if (del) del.onclick = async () => { if (!(await confirmBox('Delete ' + p.name + '?', 'Its links and reported results are removed. Click history stays in Traffic.', 'Delete', true))) return; await guard(() => X3API.del('/api/admin/affiliates/' + id), 'Partner deleted'); m.close(); affiliates(); };
  $$('[data-lon]', m.root).forEach(b => b.onclick = async () => { const lid = b.closest('tr').dataset.l; await guard(() => X3API.put('/api/admin/affiliates/links/' + lid, { active: !b.classList.contains('on') })); b.classList.toggle('on'); });
  $$('[data-ldel]', m.root).forEach(b => b.onclick = async () => { await guard(() => X3API.del('/api/admin/affiliates/links/' + b.closest('tr').dataset.l), 'Link removed'); reopen(); });
  $('[data-ladd]', m.root).onclick = async () => { await guard(() => X3API.post('/api/admin/affiliates/' + id + '/links', formData($('#newLink', m.root))), 'Link added'); reopen(); };
  $('[data-sadd]', m.root).onclick = async () => { const d = formData($('#newStat', m.root)); await guard(() => X3API.put('/api/admin/affiliates/' + id + '/stats/' + d.day, d), 'Saved'); reopen(); };
  $$('[data-sdel]', m.root).forEach(b => b.onclick = async () => { await guard(() => X3API.del('/api/admin/affiliates/' + id + '/stats/' + b.dataset.sdel), 'Deleted'); reopen(); });
  $('[data-csv]', m.root).onchange = async (e) => { const f = e.target.files[0]; if (!f) return; const csv = await f.text(); const r = await guard(() => X3API.post('/api/admin/affiliates/' + id + '/stats/import', { csv })); toast(`Imported ${r.imported} day${r.imported === 1 ? '' : 's'}`, 'ok'); reopen(); };
}

/* ---------------- page views ---------------- */
let pvDays = 30, pvPath = '', pvReq = 0;
async function pageviews() {
  const req = ++pvReq;
  const t = await X3API.get(`/api/admin/pageviews?days=${pvDays}${pvPath ? '&path=' + encodeURIComponent(pvPath) : ''}`);
  if (req !== pvReq || (location.hash || '').replace(/^#/, '') !== 'pageviews') return;   // a newer request or another view won
  const tt = t.totals, day = (i) => new Date(Date.now() - (t.days - 1 - i) * 864e5).toISOString().slice(5, 10);
  const devName = { desktop: 'Desktop', mobile: 'Phone', tablet: 'Tablet' };
  const from = (r) => (r === 'self' ? 'on-site' : r || 'direct');
  const share = (v) => (tt.views ? Math.round(v / tt.views * 100) + '%' : '');
  main().innerHTML = head('Page <em>views</em>', 'Every page x3star.live serves, counted on the server: no tracking script and no cookies. Crawlers and your own admin visits are left out.', '<button class="btn" id="pvRf">Refresh</button>') +
    tabs('pvTabs', [['7', '7 days'], ['30', '30 days'], ['90', '90 days']], String(pvDays)) +
    (pvPath ? `<div class="panel pad row" style="justify-content:space-between;margin-bottom:16px"><span>Showing <b class="mono">${esc(pvPath)}</b> only · ${fmt.num(tt.allTime)} views in saved history</span><div class="row"><a class="btn sm" href="${esc(pvPath)}" target="_blank" rel="noopener">Open page ↗</a><button class="btn sm" id="pvAll">All pages</button></div></div>` : '') + `
    <div class="grid g5">${[['Views · ' + t.days + 'd', fmt.num(tt.views), `${fmt.num(tt.allTime)} in saved history`], ['Unique visitors · ' + t.days + 'd', fmt.num(tt.visitors), tt.visitors ? `${(tt.views / tt.visitors).toFixed(1)} pages each` : 'no visits yet'], ['Views · 24h', fmt.num(tt.views24h), `${fmt.num(tt.visitors24h)} visitors`], ['On site now', fmt.num(tt.liveNow), 'last 5 minutes'], ['Bot hits filtered', fmt.num(tt.bots), 'crawlers · ' + t.days + 'd']].map(([k, v, sub]) => `<div class="panel kpi"><small>${k}</small><b>${v}</b><span>${sub}</span></div>`).join('')}</div>
    <div class="grid g2" style="margin-top:16px">
      <div class="panel pad"><h3 class="t">Views per day</h3>${bars(t.series.views, (v, i) => `${day(i)} · ${fmt.num(v)} views`, 'blue')}</div>
      <div class="panel pad"><h3 class="t">Unique visitors per day</h3>${bars(t.series.visitors, (v, i) => `${day(i)} · ${fmt.num(v)} visitors`, 'green')}</div>
    </div>
    ${pvPath ? '' : `<h3 class="t" style="margin:22px 0 10px">Pages <small>top ${t.pages.length} · ${t.days}d</small></h3>
    <div class="panel tbl-wrap"><table class="tbl"><thead><tr><th>Page</th><th class="r">Views</th><th class="r">Visitors</th><th class="r">Share</th><th></th></tr></thead><tbody>${t.pages.map(p => `<tr><td class="mono">${esc(p.path)}</td><td class="r num">${fmt.num(p.views)}</td><td class="r num">${fmt.num(p.visitors)}</td><td class="r dim">${share(p.views)}</td>
      <td class="r"><div class="row" style="justify-content:flex-end"><button class="btn sm" data-pv="${esc(p.path)}">Details</button><a class="btn sm" href="${esc(p.path)}" target="_blank" rel="noopener" aria-label="Open ${esc(p.path)}">↗</a></div></td></tr>`).join('') || '<tr><td colspan="5" class="empty">No page views yet. They appear here as soon as someone opens the site.</td></tr>'}</tbody></table></div>`}
    <div class="grid g3" style="margin-top:16px">
      <div class="panel pad"><h3 class="t">Where visitors come from</h3><ul class="list">${t.referrers.map(x => `<li><span>${esc(x.referrer)}</span><b>${fmt.num(x.views)}</b></li>`).join('') || '<li class="dim">No visits yet</li>'}</ul></div>
      <div class="panel pad"><h3 class="t">Devices</h3><ul class="list">${t.devices.map(x => `<li><span>${esc(devName[x.device] || x.device)} <span class="dim">· ${share(x.views)}</span></span><b>${fmt.num(x.views)}</b></li>`).join('') || '<li class="dim">No visits yet</li>'}</ul></div>
      <div class="panel pad"><h3 class="t">Campaigns <small>utm_campaign / utm_source, c / s</small></h3><ul class="list">${t.campaigns.map(x => `<li><span>${esc(x.campaign)} <span class="dim">· ${esc(x.source)}</span></span><b>${fmt.num(x.views)}</b></li>`).join('') || '<li class="dim">No tagged visits yet</li>'}</ul></div>
      ${t.countries.length ? `<div class="panel pad"><h3 class="t">Countries</h3><ul class="list">${t.countries.map(x => `<li><span class="mono">${esc(x.country)}</span><b>${fmt.num(x.views)}</b></li>`).join('')}</ul></div>` : ''}
    </div>
    <h3 class="t" style="margin:22px 0 10px">Latest visits</h3>
    <div class="panel tbl-wrap"><table class="tbl"><thead><tr><th>When</th><th>Page</th><th>From</th><th>Device</th>${t.countries.length ? '<th>Country</th>' : ''}</tr></thead><tbody>${t.recent.map(v => `<tr><td class="dim">${fmt.ago(v.created_at)}</td><td class="mono">${esc(v.path)}</td><td>${esc(from(v.referrer))}</td><td>${esc(devName[v.device] || v.device)}</td>${t.countries.length ? `<td class="mono">${esc(v.country || '—')}</td>` : ''}</tr>`).join('') || `<tr><td colspan="${t.countries.length ? 5 : 4}" class="empty">No visits yet.</td></tr>`}</tbody></table></div>`;
  wireTabs('pvTabs', (d) => { pvDays = Number(d); pageviews(); });
  $('#pvRf').onclick = pageviews;
  const allBtn = $('#pvAll'); if (allBtn) allBtn.onclick = () => { pvPath = ''; pageviews(); };
  $$('[data-pv]').forEach(b => b.onclick = () => { pvPath = b.dataset.pv; pageviews(); });
}

/* ---------------- growth: subscribers · content refresh · distribution · repurpose ---------------- */
let grTab = 'subscribers', grList = '', grSlug = '', grReq = 0;
const GR_CHANNEL = { canonical: 'Canonical (no tags)', reddit: 'Reddit', x: 'X', telegram: 'Telegram', discord: 'Discord', forum: 'Forum', newsletter: 'Newsletter', directory: 'Directory listing', guest_post: 'Guest post', podcast: 'Podcast', video: 'Video', other: 'Other' };
const grCopy = (text) => navigator.clipboard ? navigator.clipboard.writeText(text).then(() => toast('Copied', 'ok'), () => toast('Copy failed — select the text instead', 'err')) : toast('Clipboard unavailable — select the text instead', 'err');
async function growth() {
  const req = ++grReq;
  const still = () => req === grReq && (location.hash || '').replace(/^#/, '') === 'growth';
  const top = head('Growth', 'Owned audience, content that needs a refresh, where you posted it and what came back. Built on the same server-side page views: no tracking scripts.') +
    tabs('grTabs', [['subscribers', 'Subscribers'], ['content', 'Content refresh'], ['distribution', 'Distribution'], ['referrals', 'Share rewards'], ['repurpose', 'Repurpose']], grTab);
  main().innerHTML = top + '<div class="panel pad dim">Loading…</div>';
  const wire = () => wireTabs('grTabs', (t) => { grTab = t; growth(); });
  wire();
  if (grTab === 'subscribers') {
    const d = await X3API.get('/api/admin/growth/subscribers' + (grList ? '?list=' + encodeURIComponent(grList) : ''));
    if (!still()) return;
    const day = (i) => new Date(Date.now() - (29 - i) * 864e5).toISOString().slice(5, 10);
    main().innerHTML = top + `
      <div class="grid g3">${d.lists.map(l => `<div class="panel kpi"><small>${esc(l.label)}</small><b>${fmt.num(l.active)}</b><span>${fmt.num(l.unsubscribed)} unsubscribed</span></div>`).join('')}
        <div class="panel kpi"><small>New signups · 30d</small><b>${fmt.num(d.series.reduce((a, b) => a + b, 0))}</b><span>${fmt.num(d.series[29])} today</span></div></div>
      <div class="grid g2" style="margin-top:16px"><div class="panel pad"><h3 class="t">Signups per day <small>30d</small></h3>${bars(d.series, (v, i) => `${day(i)} · ${v}`, 'green')}</div>
        <div class="panel pad"><h3 class="t">Export for your email service</h3><p class="note">CSV of active subscribers with consent time, consent wording, signup page, UTM tags and a working unsubscribe link for each row. Addresses are <b>not confirmed</b> (<span class="mono">email_confirmed = no</span>): send the email service's confirmation (double opt-in) email before any regular send. Many mainstream email services do not accept adult businesses: check the provider's acceptable-use policy before you import.</p>
          <div class="row" style="margin-top:12px">${['', ...d.lists.map(l => l.id)].map(id => `<a class="btn sm" href="/api/admin/growth/subscribers.csv${id ? '?list=' + id : ''}" download>Download ${id || 'all'} CSV</a>`).join('')}</div></div></div>
      <div class="grid g2" style="margin-top:16px"><div class="panel pad"><h3 class="t">Signup pages</h3><ul class="list">${d.bySource.map(x => `<li><span class="mono">${esc(x.page)}</span><b>${fmt.num(x.n)}</b></li>`).join('') || '<li class="dim">No signups yet</li>'}</ul></div>
        <div class="panel pad"><h3 class="t">Signup campaigns <small>utm_source · utm_campaign</small></h3><ul class="list">${d.byCampaign.map(x => `<li><span>${esc(x.source || '(none)')} <span class="dim">· ${esc(x.campaign || '(none)')}</span></span><b>${fmt.num(x.n)}</b></li>`).join('') || '<li class="dim">No tagged signups yet</li>'}</ul></div></div>
      <div class="row" style="justify-content:space-between;margin:22px 0 10px"><h3 class="t" style="margin:0">Latest subscribers</h3>${tabs('grLists', [['', 'All lists'], ...d.lists.map(l => [l.id, l.id])], grList)}</div>
      <div class="panel tbl-wrap"><table class="tbl"><thead><tr><th>Email</th><th>List</th><th>Status</th><th>Signup page</th><th>Source</th><th>Consented</th><th></th></tr></thead><tbody>${d.rows.map(r => `<tr><td class="mono">${esc(r.email)}</td><td>${esc(r.list)}</td><td><span class="tag ${r.status === 'active' ? 'approved' : ''}">${esc(r.status)}</span></td><td class="mono dim">${esc(r.source_path || '—')}</td><td>${esc([r.utm_source, r.utm_campaign].filter(Boolean).join(' · ') || '—')}</td><td class="dim">${fmt.date(r.consent_at)}</td>
        <td class="r"><button class="btn sm red" data-grdel="${r.id}" data-email="${esc(r.email)}">Erase</button></td></tr>`).join('') || '<tr><td colspan="7" class="empty">No subscribers yet. Signup boxes are on journal articles, topic guides, the journal index and casting pages.</td></tr>'}</tbody></table></div>`;
    wire();
    wireTabs('grLists', (l) => { grList = l; growth(); });
    $$('[data-grdel]').forEach(b => b.onclick = async () => {
      if (!await confirmBox('Erase subscriber?', `Permanently delete ${b.dataset.email} and its consent record. Use this for erasure requests; for an ordinary opt-out, the unsubscribe link keeps a record that they opted out.`, 'Erase', true)) return;
      await guard(() => X3API.del('/api/admin/growth/subscribers/' + b.dataset.grdel), 'Erased'); growth();
    });
    return;
  }
  if (grTab === 'content') {
    const d = await X3API.get('/api/admin/growth/content?days=90');
    if (!still()) return;
    const label = { due: 'Refresh due', soon: 'Refresh soon', fresh: 'Fresh' }, cls = { due: 'rejected', soon: 'pending', fresh: 'approved' };
    main().innerHTML = top + `
      <div class="grid g4">${[['Refresh due', d.counts.due, `updated ${d.refreshDueDays}+ days ago`], ['Refresh soon', d.counts.soon, `updated ${d.refreshSoonDays}+ days ago`], ['Fresh', d.counts.fresh, 'recently updated'], ['No views · 90d', d.zeroViews, 'promote, merge or improve']].map(([k, v, sub]) => `<div class="panel kpi"><small>${k}</small><b>${fmt.num(v)}</b><span>${sub}</span></div>`).join('')}</div>
      <p class="note" style="margin:14px 0">Order: refresh status, then priority = human views in the last 90 days × how overdue the page is. Refresh the top rows first: add new facts and links, then change the article's <span class="mono">updated</span> date in <span class="mono">server/content</span> only when the content really changed.</p>
      <div class="panel tbl-wrap"><table class="tbl"><thead><tr><th>Article</th><th>Audience</th><th>Status</th><th>Updated</th><th class="r">Views · 90d</th><th class="r">Visitors</th><th class="r">Priority</th><th></th></tr></thead><tbody>${d.articles.map(a => `<tr><td><b>${esc(a.title)}</b><div class="note mono">${esc(a.path)}</div></td><td>${esc(a.audience)}</td><td><span class="tag ${cls[a.status]}">${label[a.status]}</span></td><td class="dim">${esc(a.updated)} <span class="note">· ${a.ageDays}d</span></td><td class="r num">${fmt.num(a.views)}</td><td class="r num">${fmt.num(a.visitors)}</td><td class="r num">${a.priority}</td>
        <td class="r"><div class="row" style="justify-content:flex-end"><button class="btn sm" data-grkit="${esc(a.slug)}">Repurpose</button><a class="btn sm" href="${esc(a.path)}" target="_blank" rel="noopener" aria-label="Open ${esc(a.path)}">↗</a></div></td></tr>`).join('')}</tbody></table></div>`;
    wire();
    $$('[data-grkit]').forEach(b => b.onclick = () => { grSlug = b.dataset.grkit; grTab = 'repurpose'; growth(); });
    return;
  }
  if (grTab === 'distribution') {
    const [d, c] = await Promise.all([X3API.get('/api/admin/growth/distribution'), X3API.get('/api/admin/growth/content?days=90')]);
    if (!still()) return;
    const pct = d.target ? Math.min(100, Math.round(d.thisWeek / d.target * 100)) : 100;
    main().innerHTML = top + `
      <div class="grid g3"><div class="panel kpi ${d.thisWeek < d.target ? 'alert' : ''}"><small>This week</small><b>${fmt.num(d.thisWeek)} / ${fmt.num(d.target)}</b><span>${pct}% of weekly target</span></div>
        <div class="panel kpi"><small>Posts logged</small><b>${fmt.num(d.posts.length)}</b><span>last 200 shown</span></div>
        <div class="panel kpi"><small>Attributed views</small><b>${fmt.num(d.byChannel.reduce((a, x) => a + x.views, 0))}</b><span>matching page + UTM, since each post</span></div></div>
      <div class="grid g2" style="margin-top:16px"><div class="panel pad"><h3 class="t">Posts per week <small>Mon–Sun, UTC</small></h3>${bars(d.weeks.map(w => w.posts), (v, i) => `week of ${d.weeks[i].weekOf} · ${v}`, 'blue')}<div class="row" style="margin-top:12px"><span class="note">Weekly target</span><input class="inp" id="grTarget" type="number" min="0" max="200" value="${d.target}" style="width:90px"><button class="btn sm" id="grTargetSave">Save</button></div></div>
        <div class="panel pad"><h3 class="t">By channel</h3><ul class="list">${d.byChannel.map(x => `<li><span>${esc(GR_CHANNEL[x.channel] || x.channel)} <span class="dim">· ${x.posts} ${x.posts === 1 ? 'post' : 'posts'} · ${fmt.num(x.visitors)} ${x.visitors === 1 ? 'visitor' : 'visitors'}</span></span><b>${fmt.num(x.views)}</b></li>`).join('') || '<li class="dim">Nothing logged yet</li>'}</ul></div></div>
      <form class="panel pad" id="grPost" style="margin-top:16px"><h3 class="t">Log a post</h3><div class="grid g4">
        <label class="field"><span>Channel</span><select class="inp" name="channel">${d.channels.map(ch => `<option value="${ch}">${esc(GR_CHANNEL[ch] || ch)}</option>`).join('')}</select></label>
        <label class="field"><span>Promoted page</span><select class="inp" name="targetPath">${['/casting', '/blog', '/kit/creator-launch', '/cam-model-guide', '/jobs', '/partners', ...c.articles.map(a => a.path)].map(p => `<option value="${esc(p)}">${esc(p)}</option>`).join('')}</select></label>
        <label class="field"><span>utm_source <small class="dim">(blank = channel)</small></span><input class="inp" name="utmSource" maxlength="80" placeholder="reddit"></label>
        <label class="field"><span>utm_campaign</span><input class="inp" name="utmCampaign" maxlength="80" placeholder="journal"></label>
        <label class="field" style="grid-column:span 2"><span>Post URL <small class="dim">(optional)</small></span><input class="inp" name="url" type="url" maxlength="500" placeholder="https://"></label>
        <label class="field"><span>Posted</span><input class="inp" name="postedAt" type="datetime-local"></label>
        <label class="field"><span>Note</span><input class="inp" name="note" maxlength="500"></label></div>
        <p class="note">Views are attributed when a visit lands on the promoted page with the same utm_source (and utm_campaign, if set) after the post time. Use the links from Repurpose so the tags match.</p>
        <button class="btn pri" style="margin-top:10px">Log post</button></form>
      <div class="panel tbl-wrap" style="margin-top:16px"><table class="tbl"><thead><tr><th>Posted</th><th>Channel</th><th>Page</th><th>Tags</th><th class="r">Views</th><th class="r">Visitors</th><th></th></tr></thead><tbody>${d.posts.map(p => `<tr><td class="dim">${fmt.date(p.posted_at)}</td><td>${esc(GR_CHANNEL[p.channel] || p.channel)}${p.url ? ` <a href="${esc(p.url)}" target="_blank" rel="noopener noreferrer">post ↗</a>` : ''}${p.note ? `<div class="note">${esc(p.note)}</div>` : ''}</td><td class="mono">${esc(p.target_path)}</td><td class="mono dim">${esc(p.utm_source)}${p.utm_campaign ? ' · ' + esc(p.utm_campaign) : ''}</td><td class="r num">${fmt.num(p.attributed.views)}</td><td class="r num">${fmt.num(p.attributed.visitors)}</td><td class="r"><button class="btn sm" data-grpdel="${p.id}">Delete</button></td></tr>`).join('') || '<tr><td colspan="7" class="empty">No posts logged yet.</td></tr>'}</tbody></table></div>`;
    wire();
    $('#grTargetSave').onclick = async () => { await guard(() => X3API.put('/api/admin/growth/distribution/target', { target: Number($('#grTarget').value) }), 'Target saved'); growth(); };
    $('#grPost').onsubmit = async (e) => {
      e.preventDefault(); const f = e.target;
      const body = { channel: f.channel.value, targetPath: f.targetPath.value, utmSource: f.utmSource.value, utmCampaign: f.utmCampaign.value, url: f.url.value.trim(), note: f.note.value };
      if (f.postedAt.value) body.postedAt = new Date(f.postedAt.value).toISOString();
      await guard(() => X3API.post('/api/admin/growth/distribution', body), 'Post logged'); growth();
    };
    $$('[data-grpdel]').forEach(b => b.onclick = async () => { if (!await confirmBox('Delete this log entry?', 'The page views stay; only this attribution row is removed.', 'Delete', true)) return; await guard(() => X3API.del('/api/admin/growth/distribution/' + b.dataset.grpdel), 'Deleted'); growth(); });
    return;
  }
  if (grTab === 'referrals') {
    const d = await X3API.get('/api/admin/growth/referrals?days=30');
    if (!still()) return;
    const sumWhere = (f, key) => d.totals.filter(f).reduce((a, x) => a + (x[key] || 0), 0);
    const paid = (kind) => sumWhere(x => x.kind === kind && x.status === 'paid', 'n');
    const STATUS = { paid: 'approved', capped: 'pending', blocked_self: 'rejected', tracked: '', no_wallet: 'pending' };
    const r = d.config;
    main().innerHTML = top + `
      <div class="grid g4">${[['Diamonds paid · 30d', fmt.num(sumWhere(() => true, 'diamonds')), `≈ ${fmt.usd(sumWhere(() => true, 'diamonds') * d.beansPerDiamond * d.beanUsd)} if gifted`], ['Beans paid · 30d', fmt.num(sumWhere(() => true, 'beans')), `${fmt.usd(sumWhere(() => true, 'beans') * d.beanUsd)} creator earnings`], ['Paid visits / sign-ups', `${fmt.num(paid('visit'))} / ${fmt.num(paid('signup'))}`, `${fmt.num(paid('purchase'))} first purchases`], ['Blocked as self-referral', fmt.num(sumWhere(x => x.status === 'blocked_self', 'n')), `${fmt.num(sumWhere(x => x.status === 'capped', 'n'))} over the daily cap`]].map(([k, v, sub]) => `<div class="panel kpi"><small>${k}</small><b>${v}</b><span>${sub}</span></div>`).join('')}</div>
      <div class="panel pad" style="margin-top:16px"><h3 class="t">Current rules ${r.enabled ? '<span class="tag approved">on</span>' : '<span class="tag rejected">off</span>'}</h3><p class="note">Fans: ${r.visitDiamonds} 💎 per new visitor (max ${r.visitDailyCap}/day), ${r.signupDiamonds} 💎 per sign-up (max ${r.signupDailyCap}/day), ${r.fanPurchasePct}% of the first pack's diamonds (max ${r.fanPurchaseMaxDiamonds}). Creators: ${r.creatorPurchasePct}% of the first purchase in beans (max ${r.creatorPurchaseMaxBeans}). First purchase must be within ${r.purchaseWindowDays} days of sign-up; test-mode orders never pay. Change these in <a href="#economy">Economy</a> → Advanced overrides (JSON), under the <span class="mono">referrals</span> key, e.g. <span class="mono">{"referrals":{"enabled":false}}</span>.</p></div>
      <h3 class="t" style="margin:22px 0 10px">Top referrers <small>30d</small></h3>
      <div class="panel tbl-wrap"><table class="tbl"><thead><tr><th>User</th><th>Role</th><th>Code</th><th class="r">Visits</th><th class="r">Sign-ups</th><th class="r">Purchases</th><th class="r">Self-blocked</th><th class="r">Diamonds</th><th class="r">Beans</th></tr></thead><tbody>${d.top.map(u => `<tr><td><b>${esc(u.name)}</b></td><td>${esc(u.role)}</td><td class="mono">${esc(u.code || '')}</td><td class="r num">${fmt.num(u.visits)}</td><td class="r num">${fmt.num(u.signups)}</td><td class="r num">${fmt.num(u.purchases)}</td><td class="r num">${u.blocked ? `<span class="tag rejected">${fmt.num(u.blocked)}</span>` : '0'}</td><td class="r num">${fmt.num(u.diamonds)}</td><td class="r num">${fmt.num(u.beans)}</td></tr>`).join('') || '<tr><td colspan="9" class="empty">No referral activity yet.</td></tr>'}</tbody></table></div>
      <h3 class="t" style="margin:22px 0 10px">Latest events</h3>
      <div class="panel tbl-wrap"><table class="tbl"><thead><tr><th>When</th><th>Referrer</th><th>Event</th><th>Status</th><th>Detail</th><th class="r">Reward</th></tr></thead><tbody>${d.recent.map(x => `<tr><td class="dim">${fmt.date(x.created_at)}</td><td>${esc(x.referrer)} <span class="dim">· ${esc(x.role)}</span></td><td>${esc(x.kind)}</td><td><span class="tag ${STATUS[x.status] || ''}">${esc(x.status.replace('_', ' '))}</span></td><td class="mono dim">${esc(x.kind === 'visit' ? x.path : x.kind === 'purchase' ? (x.order_id || '') + (x.referred ? ' · ' + x.referred : '') : (x.referred || ''))}</td><td class="r num">${x.diamonds ? fmt.num(x.diamonds) + ' 💎' : x.beans ? fmt.num(x.beans) + ' beans' : '—'}</td></tr>`).join('') || '<tr><td colspan="6" class="empty">Nothing yet.</td></tr>'}</tbody></table></div>`;
    wire();
    return;
  }
  /* repurpose */
  const c = await X3API.get('/api/admin/growth/content?days=90');
  if (!still()) return;
  if (!grSlug || !c.articles.some(a => a.slug === grSlug)) grSlug = c.articles[0] ? c.articles[0].slug : '';
  const k = grSlug ? await X3API.get('/api/admin/growth/kit/' + encodeURIComponent(grSlug)) : null;
  if (!still()) return;
  const block = (title, text, note = '') => `<div class="panel pad"><div class="row" style="justify-content:space-between"><h3 class="t" style="margin:0">${title}</h3><button class="btn sm" data-grcopy="${esc(text)}">Copy</button></div>${note ? `<p class="note">${note}</p>` : ''}<textarea class="inp" readonly rows="${Math.max(5, Math.min(14, Math.ceil(String(text).length / 55) + String(text).split('\n').length))}" style="margin-top:10px">${esc(text)}</textarea></div>`;
  main().innerHTML = top + `
    <div class="panel pad row" style="gap:12px"><label class="field" style="flex:1"><span>Article</span><select class="inp" id="grSlug">${c.articles.map(a => `<option value="${esc(a.slug)}" ${a.slug === grSlug ? 'selected' : ''}>${esc(a.title)}</option>`).join('')}</select></label>${k ? `<a class="btn sm" href="${esc(k.links.canonical)}" target="_blank" rel="noopener">Open ↗</a>` : ''}</div>
    ${k ? `<ul class="note" style="margin:14px 0">${k.notes.map(n => `<li>${esc(n)}</li>`).join('')}</ul>
    <div class="grid g2">${block('X post', k.snippets.xPost, 'Fits 280 characters with the link counted as 23.')}${block('Reddit / forum post', 'Title: ' + k.snippets.reddit.title + '\n\n' + k.snippets.reddit.body, 'Keep the disclosure line.')}
      <div class="panel pad"><h3 class="t" style="margin:0">X thread</h3><p class="note">${k.snippets.thread.length} posts. Copy and post them in order.</p><ol class="list" style="padding-left:0;list-style:none">${k.snippets.thread.map((t, i) => `<li style="align-items:flex-start;gap:10px"><span style="white-space:pre-wrap;flex:1"><b class="dim">${i + 1}.</b> ${esc(t)}</span><button class="btn sm" data-grcopy="${esc(t)}">Copy</button></li>`).join('')}</ol></div>${block('Telegram (HTML mode)', k.snippets.telegram)}
      ${block('Discord', k.snippets.discord)}${block('Newsletter', 'Subject: ' + k.snippets.newsletter.subject + '\nPreview: ' + k.snippets.newsletter.preview + '\n\n' + k.snippets.newsletter.body)}</div>
    <h3 class="t" style="margin:22px 0 10px">Tagged links</h3><div class="panel tbl-wrap"><table class="tbl"><tbody>${Object.entries(k.links).map(([ch, url]) => `<tr><td>${esc(GR_CHANNEL[ch] || ch)}</td><td class="mono" style="word-break:break-all">${esc(url)}</td><td class="r"><button class="btn sm" data-grcopy="${esc(url)}">Copy</button></td></tr>`).join('')}</tbody></table></div>` : '<div class="panel pad empty">No articles.</div>'}
    <form class="panel pad" id="grUtm" style="margin-top:16px"><h3 class="t">UTM link builder <small>any page</small></h3><div class="grid g5">
      <label class="field"><span>Path</span><input class="inp" name="path" value="/casting" maxlength="200"></label><label class="field"><span>utm_source</span><input class="inp" name="source" placeholder="telegram" maxlength="80"></label><label class="field"><span>utm_medium</span><input class="inp" name="medium" placeholder="social" maxlength="80"></label><label class="field"><span>utm_campaign</span><input class="inp" name="campaign" placeholder="casting_dec" maxlength="80"></label><label class="field"><span>utm_content</span><input class="inp" name="content" maxlength="80"></label></div>
      <div class="row" style="margin-top:10px"><input class="inp mono" id="grUtmOut" readonly><button class="btn sm" type="button" id="grUtmCopy">Copy</button></div></form>`;
  wire();
  $('#grSlug').onchange = (e) => { grSlug = e.target.value; growth(); };
  $$('[data-grcopy]').forEach(b => b.onclick = () => grCopy(b.dataset.grcopy));
  const origin = k ? new URL(k.links.canonical).origin : location.origin;
  const build = () => { const f = $('#grUtm'); let path = f.path.value.trim() || '/'; if (!path.startsWith('/') || path.startsWith('//')) path = '/' + path.replace(/^\/+/, ''); const u = new URL(origin + path); [['utm_source', f.source], ['utm_medium', f.medium], ['utm_campaign', f.campaign], ['utm_content', f.content]].forEach(([key, input]) => { const v = input.value.trim().toLowerCase().replace(/[^a-z0-9_.-]+/g, '_'); if (v) u.searchParams.set(key, v); }); $('#grUtmOut').value = u.href; };
  $('#grUtm').oninput = build; $('#grUtm').onsubmit = (e) => e.preventDefault(); build();
  $('#grUtmCopy').onclick = () => grCopy($('#grUtmOut').value);
}

/* ---------------- traffic ---------------- */
async function traffic() {
  const t = await X3API.get('/api/admin/traffic?days=14');
  main().innerHTML = head('Affiliate <em>traffic</em>', 'Clicks on partner links: creator "Also live on" rooms plus the footer, ad and apply-page placements set in Partners. Each click is logged here, then forwarded to the affiliate URL.') + `
    <div class="grid g3"><div class="panel kpi"><small>Clicks · 14d</small><b>${fmt.num(t.total)}</b></div><div class="panel kpi"><small>Unique visitors</small><b>${fmt.num(t.unique)}</b></div><div class="panel kpi"><small>Top site</small><b>${esc(t.bySite[0] ? t.bySite[0].site : '—')}</b><span>${t.bySite[0] ? fmt.num(t.bySite[0].clicks) + ' clicks' : ''}</span></div></div>
    <div class="panel pad" style="margin-top:16px"><h3 class="t">Clicks per day</h3>${bars(t.series, (v, i) => `${new Date(Date.now() - (t.days - 1 - i) * 864e5).toISOString().slice(5, 10)} · ${v}`, 'blue')}</div>
    <div class="grid g3" style="margin-top:16px"><div class="panel pad"><h3 class="t">By site</h3><ul class="list">${t.bySite.map(x => `<li><span>${esc(x.site)}</span><b>${fmt.num(x.clicks)}</b></li>`).join('') || '<li class="dim">No clicks yet</li>'}</ul></div>
      <div class="panel pad"><h3 class="t">By creator</h3><ul class="list">${t.byCreator.map(x => `<li><span>${esc(x.name || x.creator_id)}</span><b>${fmt.num(x.clicks)}</b></li>`).join('') || '<li class="dim">No clicks yet</li>'}</ul></div>
      <div class="panel pad"><h3 class="t">Top partner videos</h3><ul class="list">${(t.byVideo || []).map(x => `<li><span>${esc(x.performer || x.id)} <span class="dim">· ${esc((x.title || '').slice(0, 40))}</span></span><b>${fmt.num(x.clicks)}</b></li>`).join('') || '<li class="dim">No clicks yet</li>'}</ul></div>
      <div class="panel pad"><h3 class="t">By placement</h3><ul class="list">${(t.byPlacement || []).map(x => `<li><span class="mono">${esc(x.placement)}</span><b>${fmt.num(x.clicks)}</b></li>`).join('') || '<li class="dim">No clicks yet</li>'}</ul></div>
      <div class="panel pad"><h3 class="t">By campaign</h3><ul class="list">${t.byCampaign.map(x => `<li><span>${esc(x.campaign)} <span class="dim">· ${esc(x.source)}</span></span><b>${fmt.num(x.clicks)}</b></li>`).join('') || '<li class="dim">No clicks yet</li>'}</ul></div></div>`;
}

/* ---------------- partners (Chaturbate affiliate) ---------------- */
async function partners() {
  const [d, t, cfgRes] = await Promise.all([X3API.get('/api/admin/partners'), X3API.get('/api/admin/traffic?days=30'), X3API.get('/api/admin/config')]);
  const cb = d.config, overrides = cfgRes.overrides;
  const clicks = Object.fromEntries((t.byPlacement || []).map(x => [x.placement, x.clicks]));
  const progs = d.programs, tourOpts = (sel, roomOnly) => d.tours.filter(x => !roomOnly || x.room).map(x => `<option value="${esc(x.key)}" ${x.key === sel ? 'selected' : ''}>${esc(x.label)}</option>`).join('');
  const slotName = { footer: 'Footer · More live cams', 'ad:728x90': 'Ad · 728×90 banner', 'ad:300x600': 'Ad · 300×600 tower', 'ad:970x250': 'Ad · 970×250 billboard', apply: 'Creator apply page' };
  main().innerHTML = head('Partner <em>links</em>', 'Your Chaturbate affiliate links. Every link on the site goes through /go/… so the click is counted here first, and carries a <span class="mono">track</span> tag so the same placement shows up in your Chaturbate stats.', '<button class="btn pri" id="pSave">Save partner settings</button>') + `
    <div class="panel pad"><div class="row" style="justify-content:space-between"><div><h3 class="t" style="margin:0">Chaturbate</h3><p class="note" style="margin:4px 0 0">Turn off to hide every Chaturbate link on the site.</p></div><button class="switch ${cb.enabled ? 'on' : ''}" id="pOn" role="switch" aria-checked="${cb.enabled}" aria-label="Chaturbate links on"></button></div>
      <div class="row" style="justify-content:space-between;margin-top:14px;padding-top:14px;border-top:1px solid var(--line)"><div><b>Live now on Chaturbate grid</b><p class="note" style="margin:4px 0 0">Real live rooms (thumbnails, viewers, tags) from Chaturbate's online-rooms feed on Home, Live and Niches. Clicks use your room link and count as <span class="mono">live_grid</span>.</p></div><button class="switch ${cb.liveGrid !== false ? 'on' : ''}" id="pGrid" role="switch" aria-label="Live grid on"></button></div></div>
    <div class="panel pad" style="margin-top:12px"><div class="row" style="justify-content:space-between;gap:16px;flex-wrap:wrap"><div><h3 class="t" style="margin:0">BongaCams live rooms</h3><p class="note" style="margin:4px 0 0">Adds a BongaCams tab to "Live right now", from BongaCash's Models Online API. Clicks use your BongaCams tracking link (Economy → Affiliates → BongaCams) and count as <span class="mono">live_grid</span>.</p></div>
      <div class="row"><label class="field" style="margin:0"><span>BongaCash affiliate ID</span><input class="inp mono" id="pBcId" value="${esc(((cfgRes.effective.partners || {}).BC || {}).affiliateId || '')}" maxlength="12" style="width:130px"></label><button class="switch ${((cfgRes.effective.partners || {}).BC || {}).liveGrid !== false ? 'on' : ''}" id="pBcGrid" role="switch" aria-label="BongaCams live grid on"></button></div></div></div>
    <h3 class="t" style="margin:22px 0 10px">Program <small>which payout plan your links earn under</small></h3>
    <div class="grid g3">${Object.entries(progs).map(([k, p]) => `<label class="panel pad" style="cursor:pointer;display:flex;gap:12px;align-items:flex-start;${k === cb.program ? 'border-color:var(--pink)' : ''}"><input type="radio" name="prog" value="${k}" ${k === cb.program ? 'checked' : ''} style="margin-top:4px"><span><b>${esc(p.label)}</b><span class="note" style="display:block;margin-top:4px">${esc(p.terms)}</span><span class="note" style="display:block;margin-top:6px">${p.tours.length} link types</span></span></label>`).join('')}</div>
    <div class="grid g2" style="margin-top:16px">
      <label class="panel pad field"><span>Campaign code</span><input class="inp mono" id="pCamp" value="${esc(cb.campaign)}" maxlength="20"></label>
      <label class="panel pad field"><span>Your Chaturbate room</span><input class="inp mono" id="pHouse" value="${esc(cb.houseRoom || '')}" maxlength="60" placeholder="room name"></label>
      <label class="panel pad field"><span>Creator "Also live on Chaturbate" link opens</span><select class="inp" id="pRoomTour">${tourOpts(cb.roomTour, true)}</select></label>
      <label class="panel pad field"><span>Track tag <small class="dim">{placement} {source} {creator}</small></span><input class="inp mono" id="pTrack" value="${esc(cb.track)}" maxlength="80"></label>
    </div>
    ${d.roomSample ? `<p class="note mono" style="margin:10px 2px;word-break:break-all">Creator room example: ${esc(d.roomSample)}</p>` : ''}
    <div class="panel tbl-wrap" style="margin-top:16px"><table class="tbl"><thead><tr><th>On</th><th>Where</th><th>Text</th><th>Links to</th><th class="r">Clicks · 30d</th><th>Resolved URL</th></tr></thead><tbody>
      ${d.placements.map(p => `<tr data-pl="${esc(p.key)}">
        <td><button class="switch ${p.on ? 'on' : ''}" data-pon aria-label="Show ${esc(p.key)}"></button></td>
        <td><b>${esc(slotName[p.slot] || p.slot)}</b><div class="dim mono" style="font-size:11px">${esc(p.key)}</div></td>
        <td><input class="inp" data-plabel value="${esc(p.label)}" maxlength="120" style="min-width:180px"></td>
        <td><select class="inp" data-ptour style="min-width:200px">${tourOpts(p.tour)}</select>${p.usedTour && p.usedTour !== p.tour ? `<div class="note" style="margin-top:4px">Not in this program — uses “${esc((d.tours.find(x => x.key === p.usedTour) || {}).label || p.usedTour)}”</div>` : ''}</td>
        <td class="r">${fmt.num(clicks[p.key] || 0)}</td>
        <td style="max-width:320px">${p.url ? `<a class="mono" href="${esc(p.url)}" target="_blank" rel="noopener noreferrer" style="font-size:11px;word-break:break-all;color:var(--mute)">${esc(p.url)} ↗</a>` : '<span class="dim">Not available</span>'}</td></tr>`).join('')}
    </tbody></table></div>
    <div id="pvAdmin" style="margin-top:28px"></div>
    <p class="note" style="margin-top:10px">Links for "a room" use your Chaturbate room above. Creators add their own Chaturbate room name in Studio → Profile; their profile then shows an "Also live on Chaturbate" link. Test a link in a private window before you advertise it.</p>`;
  partnerVideosPanel();
  $('#pOn').onclick = (e) => e.currentTarget.classList.toggle('on');
  $('#pGrid').onclick = (e) => e.currentTarget.classList.toggle('on');
  $('#pBcGrid').onclick = (e) => e.currentTarget.classList.toggle('on');
  $$('[data-pon]').forEach(b => b.onclick = () => b.classList.toggle('on'));
  $$('input[name=prog]').forEach(r => r.onchange = () => $$('input[name=prog]').forEach(x => x.closest('label').style.borderColor = x.checked ? 'var(--pink)' : ''));
  $('#pSave').onclick = async () => {
    const ov = JSON.parse(JSON.stringify(overrides));
    ov.partners = ov.partners || {};
    ov.partners.CB = { enabled: $('#pOn').classList.contains('on'), program: ($('input[name=prog]:checked') || {}).value, campaign: $('#pCamp').value.trim(), houseRoom: $('#pHouse').value.trim(), roomTour: $('#pRoomTour').value, track: $('#pTrack').value.trim(), liveGrid: $('#pGrid').classList.contains('on') };
    ov.partners.BC = { liveGrid: $('#pBcGrid').classList.contains('on'), affiliateId: $('#pBcId').value.trim() };
    ov.partners.placements = Object.fromEntries($$('[data-pl]').map(tr => { const cur = d.placements.find(p => p.key === tr.dataset.pl); return [tr.dataset.pl, { slot: cur.slot, tour: $('[data-ptour]', tr).value, label: $('[data-plabel]', tr).value.trim(), sub: cur.sub || '', on: $('[data-pon]', tr).classList.contains('on'), ...(cur.room ? { room: cur.room } : {}) }]; }));
    await guard(() => X3API.put('/api/admin/config', { overrides: ov }), 'Partner links saved');
    partners();
  };
}

async function partnerVideosPanel() {
  const box = $('#pvAdmin'); if (!box) return;
  const d = await X3API.get('/api/admin/partner-videos');
  let filter = '';
  const rows = () => d.videos.filter(v => !filter || (v.performer + ' ' + v.title + ' ' + v.tags.join(' ')).toLowerCase().includes(filter));
  const paint = () => {
    const list = rows();
    $('#pvRows').innerHTML = list.map(v => `<tr data-id="${esc(v.id)}"><td><img src="${esc(v.thumbs[0])}" alt="" loading="lazy" style="width:96px;height:60px;object-fit:cover;border-radius:8px;display:block;background:#000"></td>
      <td><b>${esc(v.performer)}</b><div class="dim mono" style="font-size:11px">${esc(v.id)}</div></td><td style="max-width:380px">${esc(v.title)}<div class="dim" style="font-size:11px;margin-top:3px">${esc(v.tags.slice(0, 6).join(' · '))}</div></td>
      <td class="r">${fmt.num(v.clicks30d)}</td><td><button class="switch ${v.hidden ? '' : 'on'}" data-pvon aria-label="Show ${esc(v.id)}"></button></td></tr>`).join('') || '<tr><td colspan="5" class="empty">No videos.</td></tr>';
    $$('[data-pvon]', box).forEach(b => b.onclick = async () => { const id = b.closest('tr').dataset.id, v = d.videos.find(x => x.id === id); const hidden = b.classList.contains('on'); await guard(() => X3API.patch('/api/admin/partner-videos/' + encodeURIComponent(id), { hidden }), hidden ? 'Hidden from the site' : 'Shown on the site'); v.hidden = hidden; b.classList.toggle('on', !hidden); });
  };
  box.innerHTML = `<div class="row" style="justify-content:space-between;align-items:flex-end;margin-bottom:12px"><div><h3 class="t" style="margin:0">BongaCams video feed <small>${fmt.num(d.total)} videos · ${fmt.num(d.hidden)} hidden · shown on the fan app's Videos page</small></h3><p class="note" style="margin:4px 0 0">Import the video export file from your BongaCams affiliate account. Re-importing updates existing clips and keeps your hide choices. Clips whose title or tags imply a minor or non-consent are never imported.</p></div>
      <div class="row"><input class="inp" id="pvFilter" placeholder="Filter by performer, title, tag" style="width:240px"><label class="btn pri" style="cursor:pointer">Import feed file<input type="file" id="pvFile" accept=".txt,text/plain" hidden></label></div></div>
    <div id="pvResult"></div>
    <div class="panel tbl-wrap"><table class="tbl"><thead><tr><th>Preview</th><th>Performer</th><th>Title</th><th class="r">Clicks · 30d</th><th>On site</th></tr></thead><tbody id="pvRows"></tbody></table></div>`;
  $('#pvFilter').oninput = (e) => { filter = e.target.value.trim().toLowerCase(); paint(); };
  $('#pvFile').onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    if (f.size > 5 * 1024 * 1024) return toast('Feed file is over 5 MB', 'err');
    const text = await f.text();
    const r = await guard(() => X3API.post('/api/admin/partner-videos/import', { text, name: f.name }));
    $('#pvResult').innerHTML = `<div class="panel pad" style="margin-bottom:12px"><b>${fmt.num(r.added)} added · ${fmt.num(r.updated)} updated · ${fmt.num(r.skipped.length)} skipped</b>${r.skipped.length ? `<ul class="list" style="margin-top:8px">${r.skipped.slice(0, 20).map(s => `<li><span class="mono">${esc(s.id)}</span><span class="dim">${esc(s.reason)}</span></li>`).join('')}</ul>` : ''}</div>`;
    const fresh = await X3API.get('/api/admin/partner-videos'); Object.assign(d, fresh); paint();
  };
  paint();
}

/* ---------------- economy ---------------- */
async function economy() {
  const { overrides, effective } = await X3API.get('/api/admin/config');
  const q = (path) => path.split('.').reduce((o, k) => (o == null ? o : o[k]), effective);
  const quick = [['welcomeDiamonds', 'Welcome diamonds'], ['beanUsd', 'Bean cash-out value (USD)'], ['minPayoutBeans', 'Minimum payout (beans)'], ['payoutWeeklyCapBeans', 'Weekly payout cap (beans)'], ['firstPurchaseMultiplier', 'First purchase multiplier'], ['defaultDailyCapUsd', 'Default daily purchase cap (USD)'], ['vipRenewRate', 'VIP renew price (fraction of list)'], ['agencyCommissionPct', 'Agency commission (%)'], ['dayOffsetMinutes', 'Day reset offset (minutes from UTC)']];
  main().innerHTML = head('Economy', 'Every number in the diamond economy. Changes apply instantly to the server and every fan app on next load.', '<button class="btn pri" id="saveQ">Save quick settings</button>') + `
    <div class="grid g3">${quick.map(([k, l]) => `<label class="panel pad field"><span>${esc(l)}</span><input class="inp" type="number" step="any" data-q="${k}" value="${esc(q(k))}"></label>`).join('')}</div>
    <div class="panel pad" style="margin-top:16px"><h3 class="t">Affiliates <small>{room} {campaign} {source} placeholders · https only</small></h3><p class="note" style="margin:0 0 12px">Chaturbate links are managed in <a href="#partners" style="color:var(--pink-2)">Partners</a>${(effective.partners && effective.partners.CB && effective.partners.CB.enabled) ? '' : ' (currently turned off there, so the template below is used)'}.</p><div class="grid g2">${Object.entries(effective.affiliates || {}).filter(([site]) => site !== 'CB' || !(effective.partners && effective.partners.CB && effective.partners.CB.enabled)).map(([site, a]) => `<label class="field"><span>${esc(a.name)} (${site})</span><input class="inp" data-aff="${site}" value="${esc(a.url)}" placeholder="https://… your affiliate link with {room}"></label>`).join('')}</div></div>
    <div class="panel pad" style="margin-top:16px"><h3 class="t">Advanced overrides <small>JSON merged over defaults · gifts, VIP, boxes, odds, packs, items…</small></h3><textarea class="inp code" id="ov">${esc(JSON.stringify(overrides, null, 2))}</textarea><div class="row" style="margin-top:10px"><button class="btn pri" id="saveJ">Validate & save JSON</button><button class="btn" id="showEff">View effective config</button><span class="note">Box odds must sum to 1. Arrays replace the default list entirely.</span></div></div>`;
  const save = async (ov) => { await guard(() => X3API.put('/api/admin/config', { overrides: ov }), 'Economy updated'); economy(); };
  $('#saveQ').onclick = () => {
    const ov = JSON.parse(JSON.stringify(overrides));
    $$('[data-q]').forEach(i => { const v = Number(i.value); if (Number.isFinite(v) && v !== q(i.dataset.q)) ov[i.dataset.q] = v; });
    $$('[data-aff]').forEach(i => { const cur = (effective.affiliates || {})[i.dataset.aff] || {}; if (i.value.trim() !== (cur.url || '')) { ov.affiliates = ov.affiliates || {}; ov.affiliates[i.dataset.aff] = { name: cur.name, url: i.value.trim() }; } });
    save(ov);
  };
  $('#saveJ').onclick = () => { let ov; try { ov = JSON.parse($('#ov').value || '{}'); } catch (e) { return toast('JSON error: ' + e.message, 'err'); } save(ov); };
  $('#showEff').onclick = () => { const m = modal(`<h3>Effective config</h3><textarea class="inp code" readonly>${esc(JSON.stringify(effective, null, 2))}</textarea><button class="btn" data-x>Close</button>`); m.root.style.width = 'min(900px,100%)'; $('[data-x]', m.root).onclick = m.close; };
}

/* ---------------- paid employer directory ---------------- */
let employerView = 0;
async function employerDirectory() {
  const version = ++employerView;
  main().innerHTML = head('Employer <em>directory</em>', 'Listing pricing, review and invoice receipts.') + '<div class="panel pad" role="status">Loading directory controls…</div>';
  try {
    const data = await X3API.get('/api/admin/employer-directory');
    if (version !== employerView || location.hash !== '#employer-jobs') return;
    const settings = data.settings, listings = data.listings || [], orders = data.orders || [], employers = data.employers || [], metrics = data.metrics || {};
    const money = cents => fmt.usd(Number(cents || 0) / 100);
    main().innerHTML = head('Employer <em>directory</em>', 'Paid directory placement is separate from free star profile boards and diamond purchases.', '<a class="btn" href="/jobs" target="_blank" rel="noopener">Open directory ↗</a>') + `
      <div class="grid g3"><div class="panel kpi"><small>Recorded live employer fees</small><b>${money(metrics.liveRevenueCents)}</b><span>Off-platform payments recorded by Admin</span></div><div class="panel kpi"><small>Test employer fees</small><b>${money(metrics.testRevenueCents)}</b><span>Simulated receipts · no money charged</span></div><div class="panel kpi"><small>Billing mode</small><b style="font-size:22px">${esc(settings.billingMode)}</b><span>${settings.available ? 'Invoice creation available' : 'Invoice creation unavailable'}</span></div></div>
      <form class="panel pad" id="employer-settings" style="margin-top:20px"><h3>New listing price</h3><div class="grid g3"><label class="field"><span>Price (USD)</span><input class="inp" name="price" type="number" min="1" max="100000" step="0.01" value="${(settings.priceCents / 100).toFixed(2)}" required></label><label class="field"><span>Display period (days)</span><input class="inp" name="days" type="number" min="1" max="180" step="1" value="${settings.durationDays}" required></label><label class="row"><input name="enabled" type="checkbox"${settings.enabled ? ' checked' : ''}> Accept new listing orders</label></div><label class="field"><span>Manual invoice instructions</span><textarea class="inp" name="instructions" maxlength="2000" rows="4" placeholder="Provide your approved off-platform payment instructions; do not put credentials here.">${esc(settings.invoiceInstructions || '')}</textarea></label><p class="note">Existing invoices retain their original amount and duration. Billing mode is configured on the server. Manual mode needs payment instructions; test mode never charges real money. Live card checkout is not connected.</p><p class="note" role="alert" id="employer-settings-error"></p><button class="btn pri" type="submit">Save future pricing</button></form>
      <form class="panel pad" id="employer-record-lookup" style="margin-top:20px"><h3>Find any directory record</h3><p class="note">Open a listing, invoice or employer by ID, including records outside the recent queues.</p><div class="row" style="align-items:end;flex-wrap:wrap"><label class="field"><span>Record type</span><select class="inp" name="type"><option value="listing">Listing</option><option value="order">Invoice</option><option value="employer">Employer account</option></select></label><label class="field" style="flex:1"><span>Record ID</span><input class="inp mono" name="record" required maxlength="160" placeholder="Listing/company number or ad_ invoice ID"></label><button class="btn" type="submit">Find record</button></div><p class="note" role="alert" id="employer-lookup-error"></p></form>
      <section style="margin-top:28px"><h2 style="font:500 28px var(--serif)">Listing review</h2>${listings.length ? `<div class="grid g2">${listings.map(job => `<article class="panel pad"><div class="row" style="justify-content:space-between"><b>${esc(job.companyName)}</b><span class="tag">${esc(job.reviewStatus)}</span></div><h3>${esc(job.title)}</h3><p class="note">${esc(job.category)} · ${esc(job.workMode)} · ${[job.location, job.state].filter(Boolean).map(esc).join(' / ') || 'Location not specified'} · ${esc(job.status)}</p><p style="white-space:pre-wrap;overflow-wrap:anywhere">${esc(job.description)}</p><p><b>${esc(job.compensation)}</b></p>${job.reviewNote ? `<p class="note">Review note: ${esc(job.reviewNote)}</p>` : ''}<div class="row" style="flex-wrap:wrap"><button class="btn grn sm" data-job-review="${job.id}" data-decision="approved">Approve content</button><button class="btn red sm" data-job-review="${job.id}" data-decision="rejected">Reject content</button></div><p class="note">Approval alone does not publish an unpaid listing. Publication also requires an active paid entitlement.</p></article>`).join('')}</div>` : '<div class="panel empty">No employer listings submitted yet.</div>'}</section>
      <section style="margin-top:28px"><h2 style="font:500 28px var(--serif)">Invoices and receipts</h2>${orders.length ? `<div class="panel tbl-wrap"><table class="tbl"><thead><tr><th>Invoice</th><th>Listing</th><th>Price / term</th><th>Status</th><th>Reference</th><th></th></tr></thead><tbody>${orders.map(order => `<tr><td class="mono">${esc(order.id)}</td><td>#${order.listingId}</td><td>${money(order.priceCents)} ${esc(order.currency)} · ${order.durationDays} days</td><td><span class="tag">${esc(order.status)}</span>${order.test ? ' <span class="tag demo">TEST · no charge</span>' : ''}</td><td class="mono" style="overflow-wrap:anywhere">${esc(order.reference || '—')}</td><td>${order.status === 'pending' && !order.test && settings.billingMode === 'manual' ? `<button class="btn sm" data-invoice-confirm="${esc(order.id)}">Record received payment</button>` : ''}${order.status === 'paid' ? `<button class="btn sm red" data-invoice-refund="${esc(order.id)}">Record full refund</button>` : ''}</td></tr>`).join('')}</tbody></table></div>` : '<div class="panel empty">No listing invoices yet.</div>'}<p class="note">Recording a receipt is an Admin attestation of an off-platform payment. Recording a refund revokes that invoice’s placement entitlement; it does not send money through a bank or processor.</p></section>
      <section style="margin-top:28px"><h2 style="font:500 28px var(--serif)">Employer accounts</h2>${employers.length ? `<div class="panel tbl-wrap"><table class="tbl"><thead><tr><th>Company</th><th>State</th><th>Status</th><th></th></tr></thead><tbody>${employers.map(company => `<tr><td>${esc(company.companyName)}</td><td>${esc(company.state || '—')}</td><td>${esc(company.status)}</td><td><button class="btn sm ${company.status === 'active' ? 'red' : ''}" data-employer-status="${company.id}" data-next-status="${company.status === 'active' ? 'suspended' : 'active'}">${company.status === 'active' ? 'Suspend directory access' : 'Restore access'}</button></td></tr>`).join('')}</tbody></table></div>` : '<div class="panel empty">No employer accounts yet.</div>'}</section>`;
    $('#employer-settings').onsubmit = async e => {
      e.preventDefault(); const form = e.target, f = form.elements, button = $('button[type=submit]', form);
      if (button.disabled || !form.reportValidity()) return;
      button.disabled = true; $('#employer-settings-error').textContent = '';
      try { const saved = await X3API.put('/api/admin/employer-directory/settings', { priceCents: Math.round(Number(f.price.value) * 100), currency: 'USD', durationDays: Number(f.days.value), invoiceInstructions: f.instructions.value, enabled: f.enabled.checked }); if (!saved || !saved.settings) throw new Error('The updated pricing was not confirmed.'); toast('Future listing pricing saved', 'ok'); if (location.hash === '#employer-jobs') employerDirectory(); }
      catch (error) { if (form.isConnected) { $('#employer-settings-error').textContent = error.message; button.disabled = false; } }
    };
    const reviewFromUI = async (button, job, done = () => {}) => {
      const fields = await promptBox(button.dataset.decision === 'approved' ? 'Approve listing content' : 'Reject listing content', [{ name: 'note', label: 'Review note', type: 'textarea', value: '' }], 'Save review');
      if (!fields) return;
      try {
        const reviewed = await X3API.post('/api/admin/employer-directory/listings/' + job.id + '/review', { decision: button.dataset.decision, note: fields.note, reviewToken: job.reviewToken });
        if (!reviewed || !reviewed.listing || reviewed.listing.id !== job.id || reviewed.listing.reviewStatus !== button.dataset.decision) throw new Error('The listing review was not confirmed.');
        done(); toast('Review saved', 'ok'); if (location.hash === '#employer-jobs') employerDirectory();
      } catch (error) { toast(error.message, 'err'); if (error.code === 'review_changed') { done(); if (location.hash === '#employer-jobs') employerDirectory(); } }
    };
    $$('[data-job-review]').forEach(button => button.onclick = () => reviewFromUI(button, listings.find(job => String(job.id) === button.dataset.jobReview)));
    const receipt = (order, refund) => {
      const m = modal(`<form id="receipt-form"><h3>${refund ? order.test ? 'Record test refund / revoke' : 'Record full off-platform refund' : 'Record received payment'}</h3>${order.test ? '<p class="tag demo">TEST INVOICE · no real money charged or refunded</p>' : ''}<p>Invoice <b>${esc(order.id)}</b> · <b>${money(order.priceCents)} ${esc(order.currency)}</b> · ${order.durationDays} days</p><label class="field"><span>${refund ? 'Refund' : 'Payment'} receipt / reference</span><input class="inp" name="reference" required minlength="3" maxlength="160"></label>${refund ? '<label class="field"><span>Note</span><textarea class="inp" name="note" maxlength="1000" rows="3"></textarea></label>' : ''}<label class="row"><input name="verified" type="checkbox" required> ${refund ? order.test ? 'I am recording a test receipt reversal only. No real payment or refund is represented.' : 'I have verified that the full invoice amount was refunded outside x3STAR. This action records that refund and does not transfer money.' : 'I have verified receipt of the full invoice amount outside x3STAR.'}</label><p class="note" role="alert" id="receipt-error"></p><div class="row" style="justify-content:flex-end"><button class="btn" type="button" data-cancel>Cancel</button><button class="btn ${refund ? 'red' : 'pri'}" type="submit">${refund ? 'Record and revoke entitlement' : 'Record payment received'}</button></div></form>`);
      $('[data-cancel]', m.root).onclick = m.close;
      $('#receipt-form', m.root).onsubmit = async event => {
        event.preventDefault(); const form = event.target, f = form.elements, button = $('button[type=submit]', form);
        if (button.disabled || !form.reportValidity()) return;
        button.disabled = true; $('#receipt-error', m.root).textContent = '';
        const body = refund ? { reference: f.reference.value, note: f.note.value } : { reference: f.reference.value, amountCents: order.priceCents, currency: order.currency };
        try { const recorded = await X3API.post('/api/admin/employer-directory/orders/' + encodeURIComponent(order.id) + (refund ? '/refund' : '/confirm'), body); if (!recorded || !recorded.order || String(recorded.order.id) !== String(order.id) || recorded.order.status !== (refund ? 'refunded' : 'paid')) throw new Error('The receipt was not confirmed by the server.'); m.close(); toast(refund ? 'Full refund recorded; invoice entitlement revoked' : 'Payment receipt recorded', 'ok'); if (location.hash === '#employer-jobs') employerDirectory(); }
        catch (error) { if (m.root.isConnected) { $('#receipt-error', m.root).textContent = error.message; button.disabled = false; } }
      };
    };
    $$('[data-invoice-confirm]').forEach(button => button.onclick = () => receipt(orders.find(order => String(order.id) === button.dataset.invoiceConfirm), false));
    $$('[data-invoice-refund]').forEach(button => button.onclick = () => receipt(orders.find(order => String(order.id) === button.dataset.invoiceRefund), true));
    const changeEmployer = async (button, company, done = () => {}) => {
      const status = button.dataset.nextStatus;
      if (!await confirmBox(status === 'suspended' ? 'Suspend this employer?' : 'Restore this employer?', status === 'suspended' ? 'Its directory ads will be hidden and new publication blocked. Payment history remains available.' : 'Eligible paid and reviewed ads can become visible again.', 'Confirm', status === 'suspended')) return;
      try {
        const changed = await X3API.post('/api/admin/employer-directory/employers/' + company.id + '/status', { status });
        if (!changed || !changed.profile || changed.profile.id !== company.id || changed.profile.status !== status) throw new Error('The employer status was not confirmed.');
        done(); toast('Employer status updated', 'ok'); if (location.hash === '#employer-jobs') employerDirectory();
      } catch (error) { toast(error.message, 'err'); }
    };
    $$('[data-employer-status]').forEach(button => button.onclick = () => changeEmployer(button, employers.find(company => String(company.id) === button.dataset.employerStatus)));
    $('#employer-record-lookup').onsubmit = async event => {
      event.preventDefault(); const form = event.target, button = $('button[type=submit]', form);
      if (button.disabled || !form.reportValidity()) return;
      const type = form.elements.type.value, id = form.elements.record.value.trim();
      button.disabled = true; $('#employer-lookup-error').textContent = '';
      try {
        const result = await X3API.get('/api/admin/employer-directory/lookup?' + new URLSearchParams({ type, id }));
        const record = result && (type === 'listing' ? result.listing : type === 'order' ? result.order : result.profile);
        if (!record || record.id === undefined) throw new Error('The requested record was not confirmed.');
        if (!form.isConnected) return;
        const details = type === 'listing' ? `<p class="note">Listing #${record.id} · Employer #${record.employerId} · ${esc(record.status)} / ${esc(record.reviewStatus)}</p><h3>${esc(record.title)}</h3><p><b>${esc(record.companyName)}</b></p><p class="note">${esc(record.category)} · ${esc(record.workMode)} · ${[record.location, record.state].filter(Boolean).map(esc).join(' / ') || 'Location not specified'}</p><p style="white-space:pre-wrap;overflow-wrap:anywhere">${esc(record.description)}</p><p><b>${esc(record.compensation)}</b></p><p class="note">Invoice: ${esc(record.activeOrderId || 'none')}</p>${record.status !== 'archived' ? '<div class="row"><button class="btn grn" data-lookup-review="approved">Approve content</button><button class="btn red" data-lookup-review="rejected">Reject content</button></div>' : ''}` : type === 'order' ? `<p class="mono" style="overflow-wrap:anywhere">${esc(record.id)}</p><p>Listing #${record.listingId} · ${money(record.priceCents)} ${esc(record.currency)} · ${record.durationDays} days</p><p>Status: ${esc(record.status)} ${record.test ? '· TEST / no real charge' : ''}</p><p class="note">Receipt: ${esc(record.reference || 'none')}</p><div class="row">${record.status === 'pending' && !record.test && settings.billingMode === 'manual' ? '<button class="btn pri" data-lookup-receipt="payment">Record received payment</button>' : ''}${record.status === 'paid' ? '<button class="btn red" data-lookup-receipt="refund">Record full refund</button>' : ''}</div>` : `<h3>${esc(record.companyName)}</h3><p>Employer #${record.id} · ${esc(record.status)}</p><p class="note">${esc(record.state || record.location || 'Location not specified')}</p><button class="btn ${record.status === 'active' ? 'red' : ''}" data-lookup-company data-next-status="${record.status === 'active' ? 'suspended' : 'active'}">${record.status === 'active' ? 'Suspend directory access' : 'Restore access'}</button>`;
        const m = modal(`<h3>Directory record</h3>${details}<div class="row" style="justify-content:flex-end;margin-top:20px"><button class="btn" data-close-lookup>Done</button></div>`);
        $('[data-close-lookup]', m.root).onclick = m.close;
        $$('[data-lookup-review]', m.root).forEach(action => { action.dataset.decision = action.dataset.lookupReview; action.onclick = () => reviewFromUI(action, record, m.close); });
        $$('[data-lookup-receipt]', m.root).forEach(action => action.onclick = () => { m.close(); receipt(record, action.dataset.lookupReceipt === 'refund'); });
        const company = $('[data-lookup-company]', m.root); if (company) company.onclick = () => changeEmployer(company, record, m.close);
      } catch (error) { if (form.isConnected) $('#employer-lookup-error').textContent = error.message; }
      finally { if (form.isConnected) button.disabled = false; }
    };
  } catch (error) {
    if (version !== employerView || location.hash !== '#employer-jobs') return;
    main().innerHTML = head('Employer <em>directory</em>', '') + `<div class="panel pad"><p role="alert">${esc(error.message)}</p><button class="btn" id="retry-employer-admin">Try again</button></div>`;
    $('#retry-employer-admin').onclick = employerDirectory;
  }
}

/* ---------------- ledger + audit ---------------- */
async function ledger() {
  const { gifts, orders } = await X3API.get('/api/admin/ledger');
  main().innerHTML = head('Ledger', 'Latest gifts and diamond purchases.') + `<div class="grid g2">
    <div class="panel tbl-wrap"><table class="tbl"><thead><tr><th>When</th><th>Fan</th><th>Creator</th><th>Gift</th><th class="r">💎</th><th class="r">Beans</th></tr></thead><tbody>${gifts.map(g => `<tr><td class="dim">${fmt.ago(g.created_at)}</td><td>${esc(g.fan)}</td><td>${esc(g.creator)}</td><td>${esc(g.gift_id)} ×${g.qty}</td><td class="r num">${fmt.num(g.diamonds)}</td><td class="r num">${fmt.num(g.beans + g.bonus_beans)}</td></tr>`).join('')}</tbody></table></div>
    <div class="panel tbl-wrap"><table class="tbl"><thead><tr><th>When</th><th>Fan</th><th>Pack</th><th class="r">USD</th><th class="r">💎</th><th>Status</th></tr></thead><tbody>${orders.map(o => `<tr><td class="dim">${fmt.ago(o.created_at)}</td><td>${esc(o.fan)}</td><td class="mono">${esc(o.pack_id)}</td><td class="r num">${fmt.usd(o.usd)}</td><td class="r num">${fmt.num(o.diamonds)}</td><td><span class="tag ${o.status}">${o.status}</span>${o.test ? ' <span class="tag demo">test</span>' : ''}</td></tr>`).join('')}</tbody></table></div></div>`;
}
async function audit() {
  const { rows } = await X3API.get('/api/admin/audit');
  main().innerHTML = head('Audit log', 'Every admin action, newest first.') + `<div class="panel tbl-wrap"><table class="tbl"><thead><tr><th>When</th><th>Admin</th><th>Action</th><th>Target</th><th>Details</th></tr></thead><tbody>${rows.map(a => `<tr><td>${fmt.date(a.created_at)}</td><td>${esc(a.actor || 'system')}</td><td class="mono">${esc(a.action)}</td><td class="mono">${esc(a.target)}</td><td class="mono dim" style="font-size:11.5px;max-width:420px;overflow:hidden;text-overflow:ellipsis">${esc(JSON.stringify(a.data))}</td></tr>`).join('') || '<tr><td colspan="5" class="empty">No actions yet.</td></tr>'}</tbody></table></div>`;
}

boot();
})();

'use strict';
/* Public suspension behavior through real HTTP and temporary SQLite; all setup uses account/Admin APIs. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

async function serverFor(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'x3-public-visibility-'));
  const child = spawn(process.execPath, ['-e', "require('./server/seed').seed({quiet:true});require('./server/index').start(0,'127.0.0.1').then(s=>console.log('VISIBILITY_PORT='+s.address().port));"], {
    cwd: path.resolve(__dirname, '..'),
    env: { ...process.env, DATA_DIR: dir, DB_FILE: path.join(dir, 'visibility.db'), NODE_ENV: 'development', COOKIE_SECURE: '0', TRUST_PROXY: '0', SEED_DEMO: '1', DEMO_TRAFFIC: '0', DEMO_PASSWORD: 'visibility-demo-test-only', ADMIN_EMAIL: 'visibility-admin@example.test', ADMIN_PASSWORD: 'visibility-admin-test-only', PAYMENTS_MODE: 'disabled' },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let closed = false;
  const exited = new Promise(resolve => child.once('exit', () => { closed = true; resolve(); }));
  t.after(async () => {
    if (!closed) child.kill('SIGTERM');
    await exited;
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const port = await new Promise((resolve, reject) => {
    let output = '', errors = '';
    const timer = setTimeout(() => reject(new Error('Visibility test server timed out')), 10000);
    child.stdout.on('data', chunk => {
      output += chunk;
      const found = output.match(/VISIBILITY_PORT=(\d+)/);
      if (found) { clearTimeout(timer); resolve(found[1]); }
    });
    child.stderr.on('data', chunk => { errors += chunk; });
    child.once('error', error => { clearTimeout(timer); reject(error); });
    child.once('exit', code => { clearTimeout(timer); reject(new Error('Visibility server exited ' + code + ': ' + errors.slice(-1500))); });
  });
  const cookies = {};
  async function call(who, method, route, body) {
    const headers = {};
    if (cookies[who]) headers.cookie = cookies[who];
    if (body !== undefined) headers['content-type'] = 'application/json';
    const response = await fetch('http://127.0.0.1:' + port + route, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const cookie = response.headers.get('set-cookie');
    if (cookie) cookies[who] = cookie.split(';')[0];
    return { status: response.status, data: await response.json() };
  }
  assert.equal((await call('admin', 'POST', '/api/auth/login', { email: 'visibility-admin@example.test', password: 'visibility-admin-test-only' })).status, 200);
  async function register(name) {
    const response = await call(name, 'POST', '/api/auth/register', { name, email: name + '@example.test', password: 'visibility-account-test-only', adult: true });
    assert.equal(response.status, 201);
    const id = response.data.user.id;
    assert.equal((await call('admin', 'POST', '/api/admin/users/' + id, { grantDiamonds: 10000, reason: 'Public visibility regression' })).status, 200);
    return id;
  }
  return { call, register };
}

test('suspended gifters disappear from the public leaderboard without erasing gift history', async t => {
  const { call, register } = await serverFor(t);
  const suspendedId = await register('suspended_gifter');
  await register('active_gifter');
  for (const name of ['suspended_gifter', 'active_gifter']) {
    assert.equal((await call(name, 'POST', '/api/econ/gift', { creatorId: 'luna', giftId: 'ring', qty: 1 })).status, 200);
  }
  const before = (await call('anon', 'GET', '/api/leaderboard/gifters')).data.rows;
  assert.deepEqual(before.find(row => row.name === 'suspended_gifter'), { name: 'suspended_gifter', diamonds: 520, gifts: 1 });
  assert.ok(before.some(row => row.name !== 'suspended_gifter' && row.name !== 'active_gifter'), 'Nonbanned seeded development accounts retain their existing visibility');

  assert.equal((await call('admin', 'POST', '/api/admin/users/' + suspendedId, { banned: true })).status, 200);
  const hidden = (await call('anon', 'GET', '/api/leaderboard/gifters')).data.rows;
  assert.equal(hidden.some(row => row.name === 'suspended_gifter'), false, 'A suspended account cannot appear as public social proof');
  assert.ok(hidden.some(row => row.name === 'active_gifter'), 'Active gifters remain visible');

  assert.equal((await call('admin', 'POST', '/api/admin/users/' + suspendedId, { banned: false })).status, 200);
  const restored = (await call('anon', 'GET', '/api/leaderboard/gifters')).data.rows;
  assert.deepEqual(restored.find(row => row.name === 'suspended_gifter'), { name: 'suspended_gifter', diamonds: 520, gifts: 1 }, 'Restoring the account restores its unchanged gift history');
});

test('families with suspended owners cannot be listed, viewed or joined and restore after unban', async t => {
  const { call, register } = await serverFor(t);
  const suspendedId = await register('suspended_owner');
  for (const name of ['active_owner', 'new_member', 'restored_member']) await register(name);
  const suspended = await call('suspended_owner', 'POST', '/api/families', { name: 'Suspended Crew', tag: 'SUSP', motto: 'Preserve our history' });
  const active = await call('active_owner', 'POST', '/api/families', { name: 'Active Crew', tag: 'ACTV' });
  assert.equal(suspended.status, 201);
  assert.equal(active.status, 201);
  const familyId = suspended.data.family.id;
  const before = (await call('anon', 'GET', '/api/families')).data.families;
  assert.ok(before.some(family => family.id === familyId));
  assert.ok(before.some(family => family.id !== familyId && family.id !== active.data.family.id), 'Nonbanned seeded families remain available in development');
  assert.equal((await call('anon', 'GET', '/api/families/' + familyId)).status, 200);

  assert.equal((await call('admin', 'POST', '/api/admin/users/' + suspendedId, { banned: true })).status, 200);
  const hidden = (await call('anon', 'GET', '/api/families')).data.families;
  assert.equal(hidden.some(family => family.id === familyId), false, 'Suspended owners cannot advertise their families');
  assert.ok(hidden.some(family => family.id === active.data.family.id));
  for (const [who, method, route] of [['anon', 'GET', '/api/families/' + familyId], ['new_member', 'POST', '/api/families/' + familyId + '/join']]) {
    const response = await call(who, method, route);
    assert.equal(response.status, 404);
    assert.equal(response.data.error.code, 'not_found');
  }
  assert.equal((await call('new_member', 'GET', '/api/me')).data.user.family, null, 'A rejected join does not change membership');
  assert.equal((await call('new_member', 'POST', '/api/families/' + active.data.family.id + '/join')).status, 200, 'Active families can still be joined');

  assert.equal((await call('admin', 'POST', '/api/admin/users/' + suspendedId, { banned: false })).status, 200);
  const restored = await call('anon', 'GET', '/api/families/' + familyId);
  assert.equal(restored.status, 200);
  assert.equal(restored.data.family.name, 'Suspended Crew');
  assert.equal(restored.data.family.motto, 'Preserve our history');
  assert.equal(restored.data.family.members, 1);
  assert.ok((await call('anon', 'GET', '/api/families')).data.families.some(family => family.id === familyId));
  assert.equal((await call('restored_member', 'POST', '/api/families/' + familyId + '/join')).status, 200);
});

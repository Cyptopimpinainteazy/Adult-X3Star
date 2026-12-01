'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const path = require('node:path');

function config(environment, overrides = {}) {
  const env = { ...process.env, NODE_ENV: environment, SEED_DEMO: '', DEMO_TRAFFIC: '', PAYMENTS_MODE: '', ...overrides };
  const script = 'const c = require("./server/config"); process.stdout.write(JSON.stringify({seed: c.SEED_DEMO, traffic: c.DEMO_TRAFFIC, payments: c.PAYMENTS_MODE}));';
  return JSON.parse(execFileSync(process.execPath, ['-e', script], { cwd: path.resolve(__dirname, '..'), env, encoding: 'utf8' }));
}

test('production starts without demo activity or test purchases when launch settings are omitted', () => {
  assert.deepEqual(config('production'), { seed: false, traffic: false, payments: 'disabled' });
});

test('development retains explicit demo and purchase simulation support', () => {
  assert.deepEqual(config('development'), { seed: true, traffic: true, payments: 'test' });
  assert.deepEqual(config('production', { SEED_DEMO: '1', DEMO_TRAFFIC: '1', PAYMENTS_MODE: 'test' }), { seed: true, traffic: true, payments: 'test' });
});

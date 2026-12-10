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

function websocketOrigins(value) {
  const env = { ...process.env, NODE_ENV: 'production', SITE_URL: '', WS_ALLOWED_ORIGINS: value };
  const script = 'process.stdout.write(JSON.stringify(require("./server/config").WS_ALLOWED_ORIGINS));';
  return JSON.parse(execFileSync(process.execPath, ['-e', script], { cwd: path.resolve(__dirname, '..'), env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }));
}

test('WebSocket aliases default to none and normalize an explicit list of plain HTTP origins', () => {
  assert.deepEqual(websocketOrigins(''), []);
  assert.deepEqual(websocketOrigins('   '), []);
  assert.deepEqual(websocketOrigins(' https://casting.x3star.net, http://localhost:8080,https://casting.x3star.net '), ['https://casting.x3star.net', 'http://localhost:8080']);
});

test('invalid or unbounded WebSocket alias configuration stops startup', () => {
  const invalid = [
    '*', 'https://*.example.test', 'wss://casting.x3star.net', 'null',
    'https://user:password@example.test', 'https://example.test/path',
    'https://example.test?query=1', 'https://example.test#fragment',
    'https://example.test,', Array.from({ length: 9 }, (_, i) => 'https://alias' + i + '.example.test').join(','),
    'https://' + 'x'.repeat(2048) + '.example.test', ' '.repeat(2049)
  ];
  for (const value of invalid) {
    assert.throws(() => websocketOrigins(value), error => error.status !== 0 && /WS_ALLOWED_ORIGINS/.test(String(error.stderr)));
  }
});

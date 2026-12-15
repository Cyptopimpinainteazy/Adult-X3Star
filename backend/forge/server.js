'use strict';
/* x3STAR Prompt Forge — isolated adult character-form service.
   Own process, own port, own DB file. NOT mounted into server/index.js (marketplace).
   Refuses to start unless FORGE_ADULT_ENABLED=1.
   Run: FORGE_ADULT_ENABLED=1 node backend/forge/server.js */
const http = require('node:http');
const cfg = require('./src/config');
const { createApp } = require('./src/app');

function start(port = cfg.PORT, host = cfg.HOST, opts = {}) {
  if (!cfg.ENABLED) return Promise.reject(new Error('FORGE_ADULT_ENABLED is not set — Prompt Forge stays off'));
  const server = http.createServer(createApp(opts));
  return new Promise((resolve) => server.listen(port, host, () => resolve(server)));
}

if (require.main === module) {
  start().then((s) => {
    const a = s.address();
    console.log(`x3STAR Prompt Forge on http://${a.address}:${a.port}/api/forge (adult features, opt-in only)`);
    if (cfg.DEV_STUBS) console.warn('[forge] FORGE_DEV_STUBS=1 — verification is FAKE. Never use in production.');
  }).catch((e) => { console.error(`[forge] ${e.message}`); process.exit(1); });
}

module.exports = { start };

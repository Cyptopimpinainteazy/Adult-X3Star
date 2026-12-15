'use strict';
/* Prompt Forge storage via Node's built-in node:sqlite (Node >= 22.13).
   Separate DB file from the marketplace (DATA_DIR/forge.db). Pass ':memory:' in tests. */
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const SCHEMA = fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8');

function openDb(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  db.exec(SCHEMA);
  const get = (sql, ...p) => db.prepare(sql).get(...p);
  const all = (sql, ...p) => db.prepare(sql).all(...p);
  const run = (sql, ...p) => db.prepare(sql).run(...p);
  function tx(fn) {
    db.exec('BEGIN');
    try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
  }
  return { db, get, all, run, tx };
}

const j = (v) => JSON.stringify(v == null ? null : v);
const pj = (s, d = null) => { if (s == null) return d; try { return JSON.parse(s); } catch { return d; } };

module.exports = { openDb, j, pj };

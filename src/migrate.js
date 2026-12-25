'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { transaction } = require('./db');

const MIGRATIONS_DIR = path.join(__dirname, '..', 'migrations');

/** Apply every migration that has not run yet, in filename order. Returns their names. */
async function migrate(db) {
  await db.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      name TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`);
  const { rows } = await db.query('SELECT name FROM schema_migrations');
  const done = new Set(rows.map(row => row.name));
  const pending = fs.readdirSync(MIGRATIONS_DIR)
    .filter(name => name.endsWith('.sql') && !done.has(name))
    .sort();

  for (const name of pending) {
    const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, name), 'utf8');
    await transaction(db, async client => {
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [name]);
    });
  }
  return pending;
}

module.exports = { migrate };

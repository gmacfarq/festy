'use strict';

const fs = require('node:fs');
const { Pool, types } = require('pg');

// Keep DATE columns as "YYYY-MM-DD". As JS Dates they shift by a day in some time zones.
types.setTypeParser(types.builtins.DATE, value => value);

function createPool({ databaseUrl, databaseCaPath }) {
  const pool = new Pool({
    connectionString: databaseUrl,
    ssl: databaseCaPath
      ? { rejectUnauthorized: true, ca: fs.readFileSync(databaseCaPath, 'utf8') }
      : undefined,
  });
  // Without a listener, a dropped idle connection would crash the process.
  pool.on('error', err => console.error('Idle database connection failed:', err.message));
  return pool;
}

/** Run `fn` with a client inside a transaction. */
async function transaction(pool, fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

module.exports = { createPool, transaction };

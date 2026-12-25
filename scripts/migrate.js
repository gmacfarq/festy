'use strict';

const { loadDatabaseConfig } = require('../src/config');
const { createPool } = require('../src/db');
const { migrate } = require('../src/migrate');

async function main() {
  const db = createPool(loadDatabaseConfig());
  try {
    const applied = await migrate(db);
    console.log(applied.length ? `Applied: ${applied.join(', ')}` : 'Already up to date.');
  } finally {
    await db.end();
  }
}

main().catch(err => {
  console.error(err);
  process.exitCode = 1;
});

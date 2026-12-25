'use strict';

const { loadDatabaseConfig } = require('../src/config');
const { createPool } = require('../src/db');
const Festival = require('../src/models/festival');
const lineup = require('../seeds/outside-lands-2023.json');

async function main() {
  const db = createPool(loadDatabaseConfig());
  try {
    const { rows } = await db.query(
      'SELECT id FROM festivals WHERE name = $1 AND date = $2', [lineup.name, lineup.date]);
    if (rows.length) {
      console.log(`${lineup.name} is already there.`);
      return;
    }
    await Festival.create(db, lineup);
    console.log(`Added ${lineup.name} with ${lineup.artists.length} artists.`);
  } finally {
    await db.end();
  }
}

main().catch(err => {
  console.error(err);
  process.exitCode = 1;
});

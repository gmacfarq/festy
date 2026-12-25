'use strict';

const fs = require('node:fs');
const { loadDatabaseConfig } = require('../src/config');
const { createPool } = require('../src/db');
const Festival = require('../src/models/festival');

/** Usage: npm run add-festival -- path/to/lineup.json (see seeds/ for the format) */
async function main(file) {
  if (!file) throw new Error('Give the path of a lineup file, such as seeds/outside-lands-2023.json.');
  const lineup = JSON.parse(fs.readFileSync(file, 'utf8'));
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

main(process.argv[2]).catch(err => {
  console.error(err);
  process.exitCode = 1;
});

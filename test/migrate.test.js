'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { migrate } = require('../src/migrate');
const Festival = require('../src/models/festival');
const { emptyDatabase } = require('./helpers');

test('upgrades a database made by the original app without losing data', async t => {
  const db = await emptyDatabase();
  t.after(() => db.end());
  await db.query(fs.readFileSync(
    path.join(__dirname, '../migrations/001_original_schema.sql'), 'utf8'));
  const when = '2024-03-01 10:00:00.123456+00:00';
  await db.query(`
    INSERT INTO artists (name, spotify_id, popularity) VALUES ('Small', 's1', 10), ('Big', 's2', 90);
    INSERT INTO festivals (name, date) VALUES ('Old Fest', '2024-06-01');
    INSERT INTO acts (artist_id, event_id) VALUES (1, 1), (2, 1);
    INSERT INTO users (username, spotify_user_id, created_at)
      VALUES ('g', 'g', '${when}'), ('g', 'g', '${when}');
    INSERT INTO playlists (user_id, name, playlist_spotify_id, created_at)
      VALUES (1, 'A', 'a', '${when}'), (2, 'B', 'b', '${when}');
    INSERT INTO tracks (track_spotify_id, artist_id, date_added) VALUES ('t', 's1', '${when}');`);

  assert.equal((await migrate(db)).length, 2);
  assert.deepEqual(await migrate(db), []);

  const { rows: playlists } = await db.query('SELECT user_id, created_at FROM playlists');
  assert.deepEqual(playlists.map(row => row.user_id), [1, 1]);
  assert.equal(playlists[0].created_at.toISOString(), '2024-03-01T10:00:00.123Z');

  const festival = await Festival.get(db, 1);
  assert.equal(festival.date, '2024-06-01');
  assert.deepEqual(festival.artists.map(artist => artist.name), ['Big', 'Small']);
});

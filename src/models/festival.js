'use strict';

const { transaction } = require('../db');

/** Escape LIKE wildcards so a search for "50%" means just that. */
const likePattern = term => `%${term.replace(/[\\%_]/g, '\\$&')}%`;

/**
 * Festivals, soonest upcoming first, followed by the most recent past ones.
 * `search` matches the festival's name or any artist on its lineup.
 */
async function list(db, { search = '', limit = 24 } = {}) {
  const { rows } = await db.query(`
    SELECT f.id, f.name, f.date, f.location, f.website, f.date < CURRENT_DATE AS past
    FROM festivals f
    WHERE $1 = ''
      OR f.name ILIKE $2
      OR EXISTS (
        SELECT 1 FROM acts a JOIN artists ar ON ar.id = a.artist_id
        WHERE a.event_id = f.id AND ar.name ILIKE $2)
    ORDER BY past, ABS(f.date - CURRENT_DATE), f.id
    LIMIT $3`, [search, likePattern(search), limit]);
  return rows;
}

/** One festival with its lineup in billing order, or null. */
async function get(db, id) {
  const { rows: [festival] } = await db.query(
    `
    SELECT id, name, date, location, website, playlist_spotify_id
    FROM festivals WHERE id = $1`, [id]);
  if (!festival) return null;

  const { rows: artists } = await db.query(`
    SELECT ar.id, ar.name, ar.spotify_id
    FROM acts a JOIN artists ar ON ar.id = a.artist_id
    WHERE a.event_id = $1
    ORDER BY a.billing NULLS LAST, ar.popularity DESC NULLS LAST, ar.name`, [id]);
  return { ...festival, artists };
}

/** Add a festival. `artists` is a list of names in billing order. */
async function create(db, { name, date, location, website, artists }) {
  return transaction(db, async client => {
    const { rows: [festival] } = await client.query(`
      INSERT INTO festivals (name, date, location, website)
      VALUES ($1, $2, $3, $4) RETURNING id`, [name, date, location, website]);

    for (const [billing, artistName] of artists.entries()) {
      const { rows: [known] } = await client.query(
        'SELECT id FROM artists WHERE lower(name) = lower($1) ORDER BY id LIMIT 1', [artistName]);
      const artist = known ?? (await client.query(
        'INSERT INTO artists (name) VALUES ($1) RETURNING id', [artistName])).rows[0];
      await client.query(`
        INSERT INTO acts (artist_id, event_id, billing) VALUES ($1, $2, $3)
        ON CONFLICT DO NOTHING`, [artist.id, festival.id, billing]);
    }
    return festival.id;
  });
}

async function setPlaylist(db, id, playlistSpotifyId) {
  await db.query(
    'UPDATE festivals SET playlist_spotify_id = $2 WHERE id = $1', [id, playlistSpotifyId]);
}

module.exports = { list, get, create, setPlaylist };

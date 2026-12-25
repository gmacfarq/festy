'use strict';

const { transaction } = require('../db');

const TRACKS_FRESH_FOR = '7 days';

/** Remember which Spotify artist this is. */
async function setSpotifyId(db, id, spotifyId) {
  // Two spellings of one artist can match the same Spotify id, which is unique.
  // The second stays unmatched in the database and is looked up each time.
  await db.query(`
    UPDATE artists SET spotify_id = $2
    WHERE id = $1 AND NOT EXISTS (SELECT 1 FROM artists WHERE spotify_id = $2)`, [id, spotifyId]);
}

/** Cached Spotify track ids, or an empty list when there are none recent enough. */
async function getCachedTracks(db, id) {
  const { rows } = await db.query(`
    SELECT track_spotify_id FROM tracks
    WHERE artist_id = $1 AND fetched_at > now() - $2::interval
    ORDER BY position`, [id, TRACKS_FRESH_FOR]);
  return rows.map(row => row.track_spotify_id);
}

async function cacheTracks(db, id, trackIds) {
  await transaction(db, async client => {
    await client.query('DELETE FROM tracks WHERE artist_id = $1', [id]);
    await client.query(`
      INSERT INTO tracks (artist_id, track_spotify_id, position)
      SELECT $1, t.id, t.position FROM unnest($2::text[]) WITH ORDINALITY AS t(id, position)
      ON CONFLICT DO NOTHING`, [id, trackIds]);
  });
}

module.exports = { setSpotifyId, getCachedTracks, cacheTracks };

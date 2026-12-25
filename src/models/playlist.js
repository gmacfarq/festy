'use strict';

async function listForUser(db, userId) {
  const { rows } = await db.query(`
    SELECT id, name, playlist_spotify_id AS spotify_id FROM playlists
    WHERE user_id = $1 ORDER BY created_at DESC, id DESC`, [userId]);
  return rows;
}

async function add(db, { userId, spotifyId, name }) {
  await db.query(
    'INSERT INTO playlists (user_id, playlist_spotify_id, name) VALUES ($1, $2, $3)',
    [userId, spotifyId, name]);
}

/** The playlist, only if it belongs to this user. */
async function getForUser(db, id, userId) {
  const { rows: [playlist] } = await db.query(`
    SELECT id, playlist_spotify_id AS spotify_id FROM playlists
    WHERE id = $1 AND user_id = $2`, [id, userId]);
  return playlist ?? null;
}

async function remove(db, id) {
  await db.query('DELETE FROM playlists WHERE id = $1', [id]);
}

module.exports = { listForUser, add, getForUser, remove };

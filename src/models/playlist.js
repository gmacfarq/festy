'use strict';

const { transaction } = require('../db');

async function listForUser(db, userId) {
  const { rows } = await db.query(`
    SELECT id, name, playlist_spotify_id AS spotify_id FROM playlists
    WHERE user_id = $1 ORDER BY created_at DESC, id DESC`, [userId]);
  return rows;
}

async function add(db, { userId, spotifyId, name }) {
  const { rows: [playlist] } = await db.query(`
    INSERT INTO playlists (user_id, playlist_spotify_id, name) VALUES ($1, $2, $3)
    RETURNING id`, [userId, spotifyId, name]);
  return playlist.id;
}

/** The playlist, only if it belongs to this user. */
async function getForUser(db, id, userId) {
  if (!/^\d{1,9}$/.test(id)) return null;
  const { rows: [playlist] } = await db.query(`
    SELECT id, playlist_spotify_id AS spotify_id FROM playlists
    WHERE id = $1 AND user_id = $2`, [id, userId]);
  return playlist ?? null;
}

/** Forget a playlist, taking it off any festival page that shows it. */
async function remove(db, id) {
  await transaction(db, async client => {
    const { rows: [playlist] } = await client.query(
      'DELETE FROM playlists WHERE id = $1 RETURNING playlist_spotify_id', [id]);
    await client.query(
      'UPDATE festivals SET playlist_spotify_id = NULL WHERE playlist_spotify_id = $1',
      [playlist?.playlist_spotify_id]);
  });
}

module.exports = { listForUser, add, getForUser, remove };

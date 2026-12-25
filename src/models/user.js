'use strict';

/** Create the user, or update their display name. Returns our id for them. */
async function upsert(db, { spotifyId, name }) {
  const { rows: [user] } = await db.query(`
    INSERT INTO users (spotify_user_id, username) VALUES ($1, $2)
    ON CONFLICT (spotify_user_id) DO UPDATE SET username = EXCLUDED.username
    RETURNING id`, [spotifyId, name]);
  return user.id;
}

module.exports = { upsert };

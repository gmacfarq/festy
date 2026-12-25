-- Spotify no longer returns popularity, so lineups keep the poster's billing order.
ALTER TABLE artists ALTER COLUMN popularity DROP NOT NULL;
ALTER TABLE acts ADD COLUMN billing INTEGER;

-- An artist can be on a lineup before being matched to Spotify.
ALTER TABLE artists ALTER COLUMN spotify_id DROP NOT NULL;

-- One row per Spotify user. Duplicates came from logging in twice at once:
-- keep the oldest and move playlists over to it.
UPDATE playlists p SET user_id = k.keep
  FROM users u
  JOIN (SELECT spotify_user_id, MIN(id) AS keep FROM users GROUP BY spotify_user_id) k
    USING (spotify_user_id)
  WHERE p.user_id = u.id AND u.id <> k.keep;
DELETE FROM users u USING users older
  WHERE u.spotify_user_id = older.spotify_user_id AND u.id > older.id;
ALTER TABLE users ADD CONSTRAINT users_spotify_user_id_key UNIQUE (spotify_user_id);

-- Real timestamps in place of text.
ALTER TABLE users ALTER COLUMN created_at DROP DEFAULT;
ALTER TABLE users ALTER COLUMN created_at TYPE TIMESTAMPTZ USING created_at::timestamptz;
ALTER TABLE users ALTER COLUMN created_at SET DEFAULT now();
ALTER TABLE playlists ALTER COLUMN created_at DROP DEFAULT;
ALTER TABLE playlists ALTER COLUMN created_at TYPE TIMESTAMPTZ USING created_at::timestamptz;
ALTER TABLE playlists ALTER COLUMN created_at SET DEFAULT now();

-- Only a cache: start it afresh, keyed by our artist id.
DROP TABLE tracks;
CREATE TABLE tracks (
  artist_id INTEGER NOT NULL REFERENCES artists(id) ON DELETE CASCADE,
  track_spotify_id TEXT NOT NULL,
  position INTEGER NOT NULL,
  fetched_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (artist_id, track_spotify_id)
);

CREATE INDEX acts_event_id_idx ON acts (event_id);
CREATE INDEX playlists_user_id_idx ON playlists (user_id);

-- Table layout required by connect-pg-simple.
CREATE TABLE session (
  sid VARCHAR PRIMARY KEY,
  sess JSON NOT NULL,
  expire TIMESTAMP(6) NOT NULL
);
CREATE INDEX session_expire_idx ON session (expire);

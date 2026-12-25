-- The schema as the Spotifest Flask app created it. IF NOT EXISTS lets this run
-- against the original database as well as an empty one.

CREATE TABLE IF NOT EXISTS artists (
  id SERIAL PRIMARY KEY,
  name VARCHAR(60) NOT NULL,
  spotify_id VARCHAR(180) NOT NULL UNIQUE,
  popularity INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS festivals (
  id SERIAL PRIMARY KEY,
  name VARCHAR(80) NOT NULL,
  date DATE NOT NULL,
  zipcode INTEGER,
  location VARCHAR(80),
  website VARCHAR(180),
  image VARCHAR(255)
);

CREATE TABLE IF NOT EXISTS acts (
  artist_id INTEGER NOT NULL REFERENCES artists(id),
  event_id INTEGER NOT NULL REFERENCES festivals(id),
  PRIMARY KEY (artist_id, event_id)
);

CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  username VARCHAR(180) NOT NULL,
  spotify_user_id VARCHAR(180) NOT NULL,
  created_at VARCHAR(180) NOT NULL
);

CREATE TABLE IF NOT EXISTS playlists (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  name VARCHAR(180) NOT NULL,
  playlist_spotify_id VARCHAR(180) NOT NULL,
  created_at VARCHAR(180) NOT NULL
);

CREATE TABLE IF NOT EXISTS tracks (
  id SERIAL PRIMARY KEY,
  track_spotify_id VARCHAR(180) NOT NULL,
  artist_id VARCHAR(180) NOT NULL REFERENCES artists(spotify_id),
  date_added VARCHAR(180) NOT NULL
);

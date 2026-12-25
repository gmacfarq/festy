-- The ready-made playlist shown on a festival's public page.
ALTER TABLE festivals ADD COLUMN playlist_spotify_id TEXT;

CREATE TABLE groups (
  id SERIAL PRIMARY KEY,
  festival_id INTEGER NOT NULL REFERENCES festivals(id),
  name TEXT NOT NULL,
  invite_token TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE group_members (
  id SERIAL PRIMARY KEY,
  group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  -- SHA-256 of the member's secret, so a leaked database can't be used to sign in.
  token_hash TEXT NOT NULL UNIQUE,
  is_organizer BOOLEAN NOT NULL DEFAULT false,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX group_members_name_idx ON group_members (group_id, lower(name));

CREATE TABLE picks (
  member_id INTEGER NOT NULL REFERENCES group_members(id) ON DELETE CASCADE,
  artist_id INTEGER NOT NULL REFERENCES artists(id) ON DELETE CASCADE,
  level TEXT NOT NULL CHECK (level IN ('must', 'maybe')),
  PRIMARY KEY (member_id, artist_id)
);

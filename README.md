# Festy

Find a music festival, pick artists from its lineup, and get a Spotify playlist.

Express, Nunjucks templates, plain JavaScript and CSS, and Postgres.

## Run it locally

You need Node 22+, Postgres, and a Spotify Premium account.

1. Create an app in the [Spotify dashboard](https://developer.spotify.com/dashboard) and add
   `http://127.0.0.1:3000/auth/spotify/callback` as a redirect URI. Spotify rejects `localhost`.
2. Copy `.env.example` to `.env` and fill it in.
3. Set up the database and start the app:

   ```sh
   createdb festy
   npm install
   npm run migrate
   npm run seed     # optional: adds the Outside Lands 2023 lineup
   npm run dev
   ```

4. Open http://127.0.0.1:3000.

## Tests

```sh
createdb festy_test
npm test
```

The tests use a real database, which they wipe, and a stand-in for Spotify. Set
`DATABASE_URL_TEST` to use a database other than `festy_test`.

## Layout

| Path | What's there |
| --- | --- |
| `src/routes` | Pages and JSON endpoints |
| `src/services/spotify.js` | Everything that talks to Spotify |
| `src/services/lineupPlaylist.js` | Turns chosen artists into a playlist |
| `src/models` | Database queries |
| `migrations` | Database changes, applied in order by `npm run migrate` |

## Spotify limits

- A personal Spotify app allows five users, each added by hand in the dashboard.
- Spotify removed its top-tracks endpoint, so songs come from track search, at most ten per artist.
- Logins last six months, then the user has to log in again.

## Upgrading the original database

Back it up, then run `npm run migrate`. It keeps festivals, artists, users and playlists, and
empties the cache of tracks. Afterwards the old app and the Spotifest poster tool can no longer
use that database safely.

The server now also needs `BASE_URL`, and `PGSSL_CA` pointing at the RDS certificate bundle.
Behind an HTTPS proxy, make sure the proxy sends `X-Forwarded-Proto`.

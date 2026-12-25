# Festy

Plan a music festival with your friends. Start a group, share the invite link, and find out
who everyone wants to see. Each festival can also have a ready-made Spotify playlist.

Express, Nunjucks templates, plain JavaScript and CSS, and Postgres.

## Run it locally

You need Node 22+ and Postgres.

```sh
cp .env.example .env
createdb festy
npm install
npm run migrate
npm run add-festival -- seeds/outside-lands-2023.json
npm run dev
```

Then open http://127.0.0.1:3000. To add another festival, write a lineup file like the one in
`seeds/`, with artists in poster order.

## Two versions

**The public site** has groups, lineups and embedded playlists. It has no Spotify credentials and
never calls Spotify's API, because a personal Spotify app is only for its owner and five others.

**The private playlist maker** is the same app with `CLIENT_ID` and `CLIENT_SECRET` set. It adds
Spotify login and playlist making, and only runs on your own computer. To set it up:

1. Create an app in the [Spotify dashboard](https://developer.spotify.com/dashboard). You need
   Spotify Premium.
2. Add `http://127.0.0.1:3000/auth/spotify/callback` as a redirect URI. Spotify rejects `localhost`.
3. Put the client ID and secret in `.env` and restart.
4. Open a festival, choose "Make a playlist for this festival", then "Show it on the festival page".

Point `DATABASE_URL` at the public site's database to publish playlists there.

## How groups stay private

Joining gives each person a secret token, kept in a cookie. Their private link contains the same
token, and only a hash of it is stored. Anyone with the invite link can join, so the organizer can
reset it. Removing someone resets it too. A lost cookie and private link can't be recovered.

Chat is for members only, and membership is checked on every request, so removing someone cuts
them off at once. Messages are not end-to-end encrypted: whoever runs the database can read them.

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
| `src/routes/groups.js`, `src/models/group.js` | Groups, invites and picks |
| `src/routes/chat.js`, `src/models/message.js` | Group chat |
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

On the public server, set `NODE_ENV=production`, `BASE_URL`, and `PGSSL_CA` pointing at the RDS
certificate bundle, and remove `CLIENT_ID` and `CLIENT_SECRET`. Festy expects one HTTPS proxy in
front of it, sending `X-Forwarded-For`.

'use strict';

const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../src/app');
const Festival = require('../src/models/festival');
const Playlist = require('../src/models/playlist');
const { Spotify } = require('../src/services/spotify');
const { normalizeName } = require('../src/services/lineupPlaylist');
const { safeReturnPath } = require('../src/routes/auth');
const { freshDatabase, listen, fakeSpotify } = require('./helpers');

let db;
let fake;
let site;
let festivalId;

before(async () => {
  db = await freshDatabase();
  fake = await fakeSpotify();
  const spotify = { clientId: 'id', clientSecret: 'secret', accountsUrl: fake.url, apiUrl: fake.url };
  site = await listen(createApp({
    db, config: { baseUrl: 'http://127.0.0.1:3000', secretKey: 'test', spotify },
  }));
});
after(async () => {
  await site.close();
  await fake.close();
  await db.end();
});
beforeEach(async () => {
  await db.query('TRUNCATE festivals, artists, users, session RESTART IDENTITY CASCADE');
  fake.calls = [];
  fake.respond = () => undefined;
  festivalId = await Festival.create(db, {
    name: 'Test Fest', date: '2023-08-11', website: 'javascript:alert(1)', artists: ['Zedd', 'Âme'],
  });
});

/** A browser with a cookie jar of one. */
function browser() {
  let cookie = '';
  return async (path, { json, ...options } = {}) => {
    const response = await fetch(site.url + path, {
      redirect: 'manual',
      ...options,
      headers: {
        cookie,
        ...(json && { 'Content-Type': 'application/json', Accept: 'application/json' }),
      },
      body: json && JSON.stringify(json),
    });
    cookie = response.headers.get('set-cookie')?.split(';')[0] ?? cookie;
    return response;
  };
}

async function logIn(visit, returnTo = '/') {
  const login = await visit(`/login?returnTo=${encodeURIComponent(returnTo)}`);
  const state = new URL(login.headers.get('location')).searchParams.get('state');
  return visit(`/auth/spotify/callback?code=abc&state=${state}`);
}

const createPlaylist = (visit, artists) => visit(
  `/festivals/${festivalId}/playlists`, { method: 'POST', json: { artists } });

test('festivals can be searched by name or artist', async () => {
  const visit = browser();
  for (const q of ['test', 'zedd']) {
    assert.match(await (await visit(`/festivals?q=${q}`)).text(), /Test Fest/);
  }
  assert.match(await (await visit('/festivals?q=%25')).text(), /Nothing matches/);
});

test('a festival page lists the lineup in order and drops unsafe links', async () => {
  const html = await (await browser()(`/festivals/${festivalId}`)).text();
  assert.ok(html.indexOf('Zedd') < html.indexOf('Âme'));
  assert.doesNotMatch(html, /javascript:alert/);
  assert.match(html, /2023-08-11/);
});

test('unknown festivals and pages are 404s', async () => {
  const visit = browser();
  for (const path of ['/festivals/999', '/festivals/abc', '/festivals/99999999999', '/nope']) {
    assert.equal((await visit(path)).status, 404, path);
  }
});

test('login returns to the page it started from and rejects a forged state', async () => {
  const visit = browser();
  assert.equal((await logIn(visit, '/festivals/1')).headers.get('location'), '/festivals/1');
  assert.equal((await visit('/playlists')).status, 200);

  const other = browser();
  await other('/login');
  assert.equal((await other('/auth/spotify/callback?code=abc&state=wrong')).status, 400);
});

test('login only returns to this site', () => {
  assert.equal(safeReturnPath('/festivals/1?x=2'), '/festivals/1?x=2');
  for (const bad of ['https://evil.com', '//evil.com', '/\\evil.com', undefined, ['/a']]) {
    assert.equal(safeReturnPath(bad), '/');
  }
});

test('creates a playlist, reports missing artists, and reuses cached songs', async () => {
  fake.respond = ({ path, query }) => (path === '/search' && query.q.includes('Âme')
    ? { body: { artists: { items: [{ id: 'x', name: 'Amelie' }] } } } : undefined);
  const visit = browser();
  await logIn(visit);

  const response = await createPlaylist(visit, [{ id: 1, count: 2 }, { id: 2, count: 1 }]);
  assert.equal(response.status, 201);
  assert.deepEqual(await response.json(), {
    id: 1, url: 'https://open.spotify.com/playlist/pl1', trackCount: 2, missing: ['Âme'],
  });
  const { body: { uris } } = fake.calls.find(call => call.path === '/playlists/pl1/items');
  assert.equal(new Set(uris).size, 2);
  assert.ok(uris.every(uri => uri.startsWith('spotify:track:Zedd-')));
  assert.match(await (await visit('/playlists')).text(), /Test Fest Playlist/);

  fake.calls = [];
  await createPlaylist(visit, [{ id: 1, count: 1 }]);
  assert.equal(fake.calls.filter(call => call.path === '/search').length, 0);
});

test('ignores songs by a different artist', async () => {
  fake.respond = ({ path, query }) => (path === '/search' && query.type === 'track'
    ? { body: { tracks: { items: [{ id: 'cover', artists: [{ id: 'someone-else' }] }] } } } : undefined);
  const visit = browser();
  await logIn(visit);
  assert.equal((await createPlaylist(visit, [{ id: 1, count: 1 }])).status, 422);
  assert.ok(!fake.calls.some(call => call.path === '/me/playlists'));
});

test('a playlist that cannot be filled is removed again', async () => {
  fake.respond = ({ path }) => (path === '/playlists/pl1/items' ? { status: 500, body: {} } : undefined);
  const visit = browser();
  await logIn(visit);
  assert.equal((await createPlaylist(visit, [{ id: 1, count: 1 }])).status, 502);
  assert.equal(fake.calls.at(-1).query.uris, 'spotify:playlist:pl1');
  assert.match(await (await visit('/playlists')).text(), /No Playlists Found/);
});

test('rejects bad playlist requests', async () => {
  const visit = browser();
  assert.equal((await createPlaylist(visit, [{ id: 1, count: 1 }])).status, 401);
  await logIn(visit);
  for (const artists of [[], 'x', [null], [{ id: 99, count: 1 }], [{ id: 1, count: 11 }], [{ id: 1, count: 'a' }]]) {
    assert.equal((await createPlaylist(visit, artists)).status, 400, JSON.stringify(artists));
  }
});

test('an expired Spotify login logs the user out with a clear message', async () => {
  const visit = browser();
  await logIn(visit);
  fake.respond = () => ({ status: 401, body: { error: { message: 'expired' } } });
  const response = await createPlaylist(visit, [{ id: 1, count: 1 }]);
  assert.equal(response.status, 401);
  assert.match((await response.json()).error, /log in again/);
  assert.equal((await visit('/playlists')).status, 302);
});

test('only the owner can delete a playlist', async () => {
  const visit = browser();
  await logIn(visit);
  const { rows: [other] } = await db.query(
    "INSERT INTO users (username, spotify_user_id) VALUES ('o', 'other') RETURNING id");
  await Playlist.add(db, { userId: other.id, spotifyId: 'theirs', name: 'Theirs' });
  await Playlist.add(db, { userId: 1, spotifyId: 'mine', name: 'Mine' });

  assert.equal((await visit('/playlists/1', { method: 'DELETE' })).status, 404);
  assert.equal((await visit('/playlists/2', { method: 'DELETE' })).status, 204);
  const { rows } = await db.query('SELECT name FROM playlists');
  assert.deepEqual(rows, [{ name: 'Theirs' }]);
});

test('a playlist shows on the festival page once published, until it is deleted', async () => {
  const visit = browser();
  await logIn(visit);
  const { id } = await (await createPlaylist(visit, [{ id: 1, count: 1 }])).json();
  const page = async () => (await visit(`/festivals/${festivalId}`)).text();
  const publish = playlistId => visit(
    `/festivals/${festivalId}/playlist`, { method: 'PUT', json: { playlistId } });

  assert.doesNotMatch(await page(), /embed\/playlist/);
  assert.equal((await publish(99)).status, 404);
  assert.equal((await publish(id)).status, 204);
  assert.match(await page(), /open\.spotify\.com\/embed\/playlist\/pl1/);
  await visit(`/playlists/${id}`, { method: 'DELETE' });
  assert.doesNotMatch(await page(), /embed\/playlist/);
});

test('logging out ends the session', async () => {
  const visit = browser();
  await logIn(visit);
  await visit('/logout', { method: 'POST' });
  assert.equal((await visit('/playlists')).status, 302);
});

test('names match despite case, accents and punctuation', () => {
  assert.equal(normalizeName('J.I.D'), normalizeName('JID'));
  assert.equal(normalizeName('L’Impératrice'), normalizeName("L'Imperatrice"));
  assert.equal(normalizeName('Coco & Breezy'), normalizeName('Coco and Breezy'));
  assert.notEqual(normalizeName('!!!'), normalizeName('???'));
});

test('login asks Spotify for the right things', () => {
  const url = new URL(new Spotify({ clientId: 'id', redirectUri: 'http://127.0.0.1:3000/cb' }).authorizeUrl('s'));
  assert.equal(url.origin, 'https://accounts.spotify.com');
  assert.equal(url.searchParams.get('scope'), 'playlist-modify-public');
});

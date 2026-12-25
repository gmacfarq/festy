'use strict';

const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { Spotify, SpotifyError, SpotifyLoginExpired } = require('../src/services/spotify');
const { fakeSpotify } = require('./helpers');

let fake;
let spotify;
const valid = () => ({ accessToken: 'a', refreshToken: 'r', expiresAt: Date.now() + 3_600_000 });
const expired = () => ({ ...valid(), expiresAt: 0 });

beforeEach(async () => {
  fake = await fakeSpotify();
  spotify = new Spotify({
    clientId: 'id', clientSecret: 'secret', redirectUri: 'http://127.0.0.1/cb',
    accountsUrl: fake.url, apiUrl: fake.url,
  });
});
afterEach(() => fake.close());

test('parallel requests share one token refresh and keep the old refresh token', async () => {
  fake.respond = ({ path }) => (path === '/api/token'
    ? { body: { access_token: 'new', expires_in: 3600 } } : undefined);
  const saved = [];
  const client = spotify.forUser(expired(), tokens => saved.push(tokens));
  await Promise.all([client.me(), client.me(), client.me()]);

  assert.equal(fake.calls.filter(call => call.path === '/api/token').length, 1);
  assert.equal(saved.length, 1);
  assert.equal(saved[0].refreshToken, 'r');
  assert.ok(fake.calls.filter(call => call.path === '/me').every(call => call.token === 'Bearer new'));
});

test('a dead refresh token asks for a new login', async () => {
  fake.respond = () => ({ status: 400, body: { error: 'invalid_grant' } });
  await assert.rejects(spotify.forUser(expired()).me(), SpotifyLoginExpired);
});

test('waits and retries when rate limited', async () => {
  let limited = false;
  fake.respond = () => {
    if (limited) return undefined;
    limited = true;
    return { status: 429, headers: { 'Retry-After': '1' }, body: {} };
  };
  assert.equal((await spotify.forUser(valid()).me()).id, 'spotify-user');
  assert.equal(fake.calls.length, 2);
});

test('does not retry a spent quota', async () => {
  fake.respond = () => ({ status: 429, body: { error: { message: 'x', reason: 'QUOTA_EXCEEDED' } } });
  await assert.rejects(spotify.forUser(valid()).me(), SpotifyError);
  assert.equal(fake.calls.length, 1);
});

test('adds tracks in batches of 100', async () => {
  const ids = Array.from({ length: 250 }, (_, i) => `t${i}`);
  await spotify.forUser(valid()).addTracks('pl1', ids);
  assert.deepEqual(fake.calls.map(call => call.body.uris.length), [100, 100, 50]);
  assert.equal(fake.calls[2].body.uris[49], 'spotify:track:t249');
});

'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadConfig } = require('../src/config');

const spotify = { CLIENT_ID: 'id', CLIENT_SECRET: 'secret' };

test('the version with Spotify credentials only listens on this computer', () => {
  const config = loadConfig({ ...spotify, BASE_URL: 'https://festy.example' });
  assert.equal(config.host, '127.0.0.1');
  assert.equal(config.baseUrl, 'http://127.0.0.1:3000');
  assert.throws(() => loadConfig({ ...spotify, NODE_ENV: 'production', BASE_URL: 'https://festy.example' }));
});

test('the public site runs without Spotify credentials', () => {
  const config = loadConfig({ NODE_ENV: 'production', BASE_URL: 'https://festy.example/' });
  assert.equal(config.spotify, null);
  assert.equal(config.baseUrl, 'https://festy.example');
  assert.throws(() => loadConfig({ NODE_ENV: 'production' }));
  assert.throws(() => loadConfig({ CLIENT_ID: 'id' }));
});

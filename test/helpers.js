'use strict';

const http = require('node:http');
const { createPool } = require('../src/db');
const { migrate } = require('../src/migrate');

const TEST_DATABASE = process.env.DATABASE_URL_TEST || 'postgres:///festy_test';

/** An empty, unmigrated test database. */
async function emptyDatabase() {
  const db = createPool({ databaseUrl: TEST_DATABASE });
  const { rows: [{ name }] } = await db.query('SELECT current_database() AS name');
  if (!name.includes('test')) throw new Error(`Refusing to wipe "${name}": not a test database.`);
  await db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public');
  return db;
}

async function freshDatabase() {
  const db = await emptyDatabase();
  await migrate(db);
  return db;
}

async function listen(handler) {
  const server = http.createServer(handler);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    close: () => { server.closeAllConnections(); return new Promise(done => server.close(done)); },
  };
}

/**
 * A stand-in for Spotify. `respond(call)` may return { status, body, headers } to
 * override an answer. Every call is recorded in `calls`.
 */
async function fakeSpotify() {
  const fake = { calls: [], respond: () => undefined };

  const defaults = ({ method, path, query, body }) => {
    if (path === '/api/token') {
      return { body: { access_token: 'access', refresh_token: 'refresh', expires_in: 3600 } };
    }
    if (path === '/me') return { body: { id: 'spotify-user', display_name: 'Test User' } };
    if (path === '/search') {
      const name = query.q.match(/^artist:"(.*)"$/)[1];
      const by = [{ id: `id-${name}` }];
      if (query.type === 'artist') return { body: { artists: { items: [{ id: by[0].id, name }] } } };
      const items = [1, 2, 3].map(n => ({ id: `${name}-${n}`, artists: by }));
      return { body: { tracks: { items } } };
    }
    if (method === 'POST' && path === '/me/playlists') return { status: 201, body: { id: 'pl1', ...body } };
    if (method === 'POST' && path === '/playlists/pl1/items') return { status: 201, body: {} };
    if (method === 'DELETE' && path === '/me/library') return { body: undefined };
    return { status: 404, body: { error: { message: 'Not found' } } };
  };

  const server = await listen(async (req, res) => {
    let text = '';
    for await (const chunk of req) text += chunk;
    const { pathname: path, searchParams } = new URL(req.url, 'http://fake');
    const isJson = req.headers['content-type']?.startsWith('application/json');
    const call = {
      method: req.method,
      path,
      query: Object.fromEntries(searchParams),
      body: isJson ? JSON.parse(text) : Object.fromEntries(new URLSearchParams(text)),
      token: req.headers.authorization,
    };
    fake.calls.push(call);
    const { status = 200, body, headers } = fake.respond(call) ?? defaults(call);
    res.writeHead(status, { 'Content-Type': 'application/json', ...headers });
    res.end(body === undefined ? '' : JSON.stringify(body));
  });

  return Object.assign(fake, server);
}

module.exports = { emptyDatabase, freshDatabase, listen, fakeSpotify };

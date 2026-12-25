'use strict';

const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../src/app');
const Festival = require('../src/models/festival');
const { freshDatabase, listen } = require('./helpers');

const BASE_URL = 'http://festy.test';
let db;
let site;

before(async () => {
  db = await freshDatabase();
  site = await listen(createApp({
    db, config: { baseUrl: BASE_URL, spotify: null, maxNewMembersPerHour: 1000 },
  }));
});
after(async () => {
  await site.close();
  await db.end();
});
beforeEach(async () => {
  await db.query('TRUNCATE festivals, artists, groups RESTART IDENTITY CASCADE');
  await Festival.create(db, { name: 'Fest', date: '2023-08-11', artists: ['Zedd', 'Cuco', 'TOPS'] });
  await Festival.create(db, { name: 'Other', date: '2023-09-11', artists: ['Elsewhere'] });
});

function browser() {
  const jar = new Map();
  return async (path, { form, json, method } = {}) => {
    const response = await fetch(site.url + path, {
      method: method ?? (form ? 'POST' : 'GET'),
      redirect: 'manual',
      headers: {
        cookie: [...jar].map(([name, value]) => `${name}=${value}`).join('; '),
        ...(json && { 'Content-Type': 'application/json', Accept: 'application/json' }),
      },
      body: json ? JSON.stringify(json) : form && new URLSearchParams(form),
    });
    for (const line of response.headers.getSetCookie()) {
      const [, name, value] = line.match(/^([^=]+)=([^;]*)/);
      if (value) jar.set(name, value); else jar.delete(name);
    }
    return response;
  };
}

const text = async response => (await response).text();
const link = (html, kind) => html.match(new RegExp(`${BASE_URL}(/${kind}/[\\w-]+)`))[1];

async function startGroup(visit, name = 'Ana') {
  const response = await visit('/groups', { form: { festivalId: 1, name: 'Crew', memberName: name } });
  assert.equal(response.headers.get('location'), '/groups/1');
  return text(visit('/groups/1'));
}

test('friends join by invite and see each other', async () => {
  const ana = browser();
  const invite = link(await startGroup(ana), 'join');
  const ben = browser();
  assert.match(await text(ben(invite)), /Join Crew/);
  assert.equal((await ben(invite, { form: { memberName: ' Ben ' } })).headers.get('location'), '/groups/1');
  assert.match(await text(ana('/groups/1')), /Ben/);
  assert.match(await text(ben('/')), /Crew/);
  // Opening the invite again goes to the group instead of joining twice.
  assert.equal((await ben(invite)).headers.get('location'), '/groups/1');
});

test('outsiders cannot see or change a group', async () => {
  await startGroup(browser());
  const outsider = browser();
  assert.equal((await outsider('/groups/1')).status, 404);
  assert.equal((await outsider('/groups/1/picks/1', { method: 'PUT', json: { level: 'must' } })).status, 404);
  assert.equal((await outsider('/join/nope')).status, 404);

  // A member of another group gets no further.
  await outsider('/groups', { form: { festivalId: 1, name: 'Mine', memberName: 'Eve' } });
  const { rows: [{ name }] } = await db.query('SELECT name FROM groups WHERE id = 2');
  assert.equal(name, 'Mine');
  assert.equal((await outsider('/groups/1')).status, 404);
});

test('a private link gets a member back in on another device', async () => {
  const html = await startGroup(browser());
  const phone = browser();
  assert.equal((await phone(link(html, 'return'))).headers.get('location'), '/groups/1');
  assert.match(await text(phone('/groups/1')), /Ana \(you\)/);
});

test('secrets are not stored in the database', async () => {
  const token = link(await startGroup(browser()), 'return').split('/').pop();
  const { rows } = await db.query('SELECT * FROM group_members');
  assert.ok(!JSON.stringify(rows).includes(token));
});

test('names must be unique within a group and not blank', async () => {
  const invite = link(await startGroup(browser()), 'join');
  assert.equal((await browser()(invite, { form: { memberName: 'ana' } })).status, 409);
  assert.equal((await browser()(invite, { form: { memberName: '  ' } })).status, 400);
  assert.equal((await browser()(invite, { form: { memberName: 'x'.repeat(41) } })).status, 400);
});

test('names are escaped', async () => {
  const ana = browser();
  const html = await startGroup(ana, '<img src=x onerror=alert(1)>');
  assert.doesNotMatch(html, /<img src=x/);
});

test('the group ranking combines picks, and picks can change', async () => {
  const ana = browser();
  const invite = link(await startGroup(ana), 'join');
  const ben = browser();
  await ben(invite, { form: { memberName: 'Ben' } });
  const pick = (visit, artist, level) => visit(
    `/groups/1/picks/${artist}`, { method: 'PUT', json: { level } });

  await pick(ana, 1, 'maybe');
  await pick(ana, 2, 'must');
  await pick(ben, 2, 'maybe');
  await pick(ben, 3, 'must');
  const ranking = async () => {
    const section = (await text(ana('/groups/1'))).match(/id="top-picks"[\s\S]*?<\/section>/)[0];
    return [...section.matchAll(/<strong>(.*?)<\/strong>/g)].map(match => match[1]);
  };
  assert.deepEqual(await ranking(), ['Cuco', 'TOPS', 'Zedd']);
  await pick(ana, 2, null);
  await pick(ana, 1, 'must');
  await pick(ana, 3, 'maybe');
  assert.deepEqual(await ranking(), ['TOPS', 'Zedd', 'Cuco']);

  assert.equal((await pick(ana, 4, 'must')).status, 404); // On another festival's lineup.
  assert.equal((await pick(ana, 1, 'love')).status, 400);
});

test('only the organizer can remove people, and that changes the invite', async () => {
  const ana = browser();
  const invite = link(await startGroup(ana), 'join');
  const ben = browser();
  await ben(invite, { form: { memberName: 'Ben' } });

  assert.equal((await ben('/groups/1/members/1/remove', { method: 'POST' })).status, 403);
  assert.equal((await ben('/groups/1/invite', { method: 'POST' })).status, 403);
  await ana('/groups/1/members/2/remove', { method: 'POST' });
  assert.equal((await ben('/groups/1')).status, 404);
  assert.equal((await ben(invite)).status, 404);
  assert.equal((await ana('/groups/1')).status, 200);
});

test('leaving hands the group on, and the last one out deletes it', async () => {
  const ana = browser();
  const invite = link(await startGroup(ana), 'join');
  const ben = browser();
  await ben(invite, { form: { memberName: 'Ben' } });
  await ana('/groups/1/leave', { method: 'POST' });
  assert.equal((await ana('/groups/1')).status, 404);
  assert.match(await text(ben('/groups/1')), /Ben \(you\) · organizer/);
  await ben('/groups/1/leave', { method: 'POST' });
  assert.equal((await db.query('SELECT 1 FROM groups')).rowCount, 0);
});

const send = (visit, body, group = 1) => visit(
  `/groups/${group}/messages`, { method: 'POST', json: { body } });
const read = async (visit, query = '') => (await visit(`/groups/1/messages${query}`)).json();

test('members can chat, and outsiders cannot', async () => {
  const ana = browser();
  const invite = link(await startGroup(ana), 'join');
  const ben = browser();
  await ben(invite, { form: { memberName: 'Ben' } });
  assert.equal((await send(ana, ' Hi <b>all</b> ')).status, 204);
  const { messages: [message] } = await read(ben);
  assert.equal(message.body, 'Hi <b>all</b>');
  assert.equal(message.name, 'Ana');
  assert.equal(message.mine, false);
  assert.equal(message.canDelete, false);

  const eve = browser();
  await eve('/groups', { form: { festivalId: 1, name: 'Eves', memberName: 'Eve' } });
  for (const visit of [browser(), eve]) {
    assert.equal((await visit('/groups/1/messages')).status, 404);
    assert.equal((await send(visit, 'let me in')).status, 404);
  }
  // An organizer elsewhere can't reach this group's messages through their own.
  assert.equal((await eve('/groups/2/messages/1', { method: 'DELETE' })).status, 404);

  await ana('/groups/1/members/2/remove', { method: 'POST' });
  assert.equal((await ben('/groups/1/messages')).status, 404);
  assert.equal((await send(ben, 'still here?')).status, 404);
});

test('members delete their own messages and organizers delete any', async () => {
  const ana = browser();
  const invite = link(await startGroup(ana), 'join');
  const ben = browser();
  await ben(invite, { form: { memberName: 'Ben' } });
  await send(ana, 'one');
  await send(ben, 'two');
  await send(ben, 'three');
  assert.equal((await ben('/groups/1/messages/1', { method: 'DELETE' })).status, 404);
  assert.equal((await ben('/groups/1/messages/2', { method: 'DELETE' })).status, 204);
  assert.equal((await ana('/groups/1/messages/3', { method: 'DELETE' })).status, 204);
  assert.deepEqual((await read(ana)).messages.map(message => message.body), ['one']);
});

test('bad messages are rejected and sending is rate limited', async () => {
  const ana = browser();
  await startGroup(ana);
  for (const body of ['', '   ', 'x'.repeat(1001), 5, null, 'a\0b']) {
    assert.equal((await send(ana, body)).status, 400, JSON.stringify(body)?.slice(0, 20));
  }
  const statuses = [];
  for (let i = 0; i < 31; i++) statuses.push((await send(ana, 'hey')).status);
  assert.ok(statuses.includes(204));
  assert.equal(statuses.at(-1), 429);
});

test('long chats load a page at a time', async () => {
  const ana = browser();
  await startGroup(ana);
  await db.query(`INSERT INTO messages (group_id, member_id, body)
    SELECT 1, 1, 'm' || n FROM generate_series(1, 60) n`);
  const latest = await read(ana);
  assert.equal(latest.earlier, true);
  assert.deepEqual([latest.messages[0].body, latest.messages.at(-1).body], ['m11', 'm60']);
  const first = await read(ana, `?before=${latest.messages[0].id}`);
  assert.equal(first.earlier, false);
  assert.deepEqual([first.messages[0].body, first.messages.at(-1).body], ['m1', 'm10']);
  assert.equal((await ana('/groups/1/messages?before=x')).status, 400);
});

test('starting groups is rate limited', async t => {
  const strict = await listen(createApp({
    db, config: { baseUrl: BASE_URL, spotify: null, maxNewMembersPerHour: 1 },
  }));
  t.after(() => strict.close());
  const start = () => fetch(`${strict.url}/groups`, {
    method: 'POST', redirect: 'manual',
    body: new URLSearchParams({ festivalId: 1, name: 'A', memberName: 'B' }),
  });
  assert.equal((await start()).status, 303);
  assert.equal((await start()).status, 429);
});

test('the public site has no Spotify login or playlist maker', async () => {
  const visit = browser();
  for (const path of ['/login', '/playlists', '/festivals/1/playlists/new']) {
    assert.equal((await visit(path)).status, 404, path);
  }
  assert.doesNotMatch(await text(visit('/festivals/1')), /Log In|Make a playlist/);
  assert.equal((await visit('/festivals/1')).headers.get('referrer-policy'), 'same-origin');
});

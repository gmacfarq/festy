'use strict';

const crypto = require('node:crypto');
const { transaction } = require('../db');
const { HttpError } = require('../errors');

const MAX_MEMBERS = 50;
const UNIQUE_VIOLATION = '23505';

const newToken = () => crypto.randomBytes(16).toString('base64url');
const hash = token => crypto.createHash('sha256').update(token).digest('hex');

async function addMember(client, groupId, name, isOrganizer) {
  const token = newToken();
  try {
    await client.query(`
      INSERT INTO group_members (group_id, name, token_hash, is_organizer)
      VALUES ($1, $2, $3, $4)`, [groupId, name, hash(token), isOrganizer]);
  } catch (err) {
    if (err.code !== UNIQUE_VIOLATION) throw err;
    throw new HttpError(409,
      `Someone called ${name} is already in this group. If that’s you, use your private link. Otherwise pick another name.`);
  }
  return token;
}

/** Start a group. Returns its id and the organizer's secret token. */
async function create(db, { festivalId, name, memberName }) {
  return transaction(db, async client => {
    const { rows: [group] } = await client.query(`
      INSERT INTO groups (festival_id, name, invite_token) VALUES ($1, $2, $3)
      RETURNING id`, [festivalId, name, newToken()]);
    return { id: group.id, token: await addMember(client, group.id, memberName, true) };
  });
}

/** Join by invite. Returns the group's id and the new member's secret token. */
async function join(db, inviteToken, memberName) {
  return transaction(db, async client => {
    // Locking the group keeps simultaneous joins from passing the limit together.
    const { rows: [group] } = await client.query(
      'SELECT id FROM groups WHERE invite_token = $1 FOR UPDATE', [inviteToken]);
    if (!group) return null;
    const { rows: [{ count }] } = await client.query(
      'SELECT count(*)::int AS count FROM group_members WHERE group_id = $1', [group.id]);
    if (count >= MAX_MEMBERS) throw new HttpError(409, `This group is full (${MAX_MEMBERS} people).`);
    return { id: group.id, token: await addMember(client, group.id, memberName, false) };
  });
}

async function getByInvite(db, inviteToken) {
  const { rows: [group] } = await db.query(`
    SELECT g.id, g.name, f.name AS festival_name, f.date AS festival_date
    FROM groups g JOIN festivals f ON f.id = g.festival_id
    WHERE g.invite_token = $1`, [inviteToken]);
  return group ?? null;
}

/** The member holding this secret, with their group's details, or null. */
async function getMember(db, token) {
  const { rows: [member] } = await db.query(`
    SELECT m.id, m.name, m.is_organizer, m.group_id,
      g.name AS group_name, g.festival_id, g.invite_token
    FROM group_members m JOIN groups g ON g.id = m.group_id
    WHERE m.token_hash = $1`, [hash(token)]);
  return member ?? null;
}

/** The groups these secrets belong to, for the home page. */
async function listForTokens(db, tokens) {
  const { rows } = await db.query(`
    SELECT g.id, g.name, f.name AS festival_name
    FROM group_members m
    JOIN groups g ON g.id = m.group_id
    JOIN festivals f ON f.id = g.festival_id
    WHERE m.token_hash = ANY($1) ORDER BY f.date DESC, g.id DESC`, [tokens.map(hash)]);
  return rows;
}

async function listMembers(db, groupId) {
  const { rows } = await db.query(`
    SELECT id, name, is_organizer FROM group_members
    WHERE group_id = $1 ORDER BY id`, [groupId]);
  return rows;
}

/** Everyone's picks in a group: { artist_id, member_id, name, level }, in joining order. */
async function listPicks(db, groupId) {
  const { rows } = await db.query(`
    SELECT p.artist_id, p.member_id, m.name, p.level
    FROM picks p JOIN group_members m ON m.id = p.member_id
    WHERE m.group_id = $1 ORDER BY m.id`, [groupId]);
  return rows;
}

/** Set or, with a null level, clear a pick. False if the artist isn't on the lineup. */
async function setPick(db, member, artistId, level) {
  if (level === null) {
    await db.query(
      'DELETE FROM picks WHERE member_id = $1 AND artist_id = $2', [member.id, artistId]);
    return true;
  }
  const { rowCount } = await db.query(`
    INSERT INTO picks (member_id, artist_id, level)
    SELECT $1, artist_id, $4 FROM acts WHERE artist_id = $2 AND event_id = $3
    ON CONFLICT (member_id, artist_id) DO UPDATE SET level = EXCLUDED.level`,
  [member.id, artistId, member.festival_id, level]);
  return rowCount > 0;
}

/** Replace the invite link, so the old one stops working. */
async function resetInvite(db, groupId) {
  await db.query('UPDATE groups SET invite_token = $2 WHERE id = $1', [groupId, newToken()]);
}

/**
 * Remove a member. If that leaves no organizer, the longest-standing member takes
 * over. An empty group is deleted.
 */
async function removeMember(db, groupId, memberId) {
  await transaction(db, async client => {
    await client.query('SELECT 1 FROM groups WHERE id = $1 FOR UPDATE', [groupId]);
    await client.query(
      'DELETE FROM group_members WHERE id = $1 AND group_id = $2', [memberId, groupId]);
    await client.query(`
      UPDATE group_members SET is_organizer = true
      WHERE id = (SELECT min(id) FROM group_members WHERE group_id = $1)
        AND NOT EXISTS (SELECT 1 FROM group_members WHERE group_id = $1 AND is_organizer)`, [groupId]);
    await client.query(`
      DELETE FROM groups WHERE id = $1
        AND NOT EXISTS (SELECT 1 FROM group_members WHERE group_id = $1)`, [groupId]);
  });
}

module.exports = {
  create, join, getByInvite, getMember, listForTokens, listMembers, listPicks, setPick,
  resetInvite, removeMember,
};

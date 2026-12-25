'use strict';

const PAGE_SIZE = 50;

/**
 * A page of a group's messages, oldest first: the latest, or those before a message id.
 * `earlier` says whether there are more to load.
 */
async function list(db, groupId, before = null) {
  const { rows } = await db.query(`
    SELECT msg.id, msg.member_id, m.name, msg.body, msg.sent_at
    FROM messages msg JOIN group_members m ON m.id = msg.member_id
    WHERE msg.group_id = $1 AND ($2::bigint IS NULL OR msg.id < $2)
    ORDER BY msg.id DESC LIMIT $3`, [groupId, before, PAGE_SIZE + 1]);
  return { earlier: rows.length > PAGE_SIZE, messages: rows.slice(0, PAGE_SIZE).reverse() };
}

async function add(db, member, body) {
  await db.query(
    'INSERT INTO messages (group_id, member_id, body) VALUES ($1, $2, $3)',
    [member.group_id, member.id, body]);
}

/** Delete a message. Members can delete their own, organizers any in their group. */
async function remove(db, member, id) {
  const { rowCount } = await db.query(`
    DELETE FROM messages WHERE id = $1 AND group_id = $2 AND (member_id = $3 OR $4)`,
  [id, member.group_id, member.id, member.is_organizer]);
  return rowCount > 0;
}

module.exports = { list, add, remove, PAGE_SIZE };

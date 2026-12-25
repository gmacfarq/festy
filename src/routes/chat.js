'use strict';

const express = require('express');
const { rateLimit } = require('express-rate-limit');
const Message = require('../models/message');
const { HttpError } = require('../errors');

const MAX_LENGTH = 1000;
const isId = value => typeof value === 'string' && /^\d{1,18}$/.test(value);

/** Group chat. Mounted behind the membership check, which sets req.member on every request. */
function chatRoutes({ db }) {
  const router = express.Router();
  const limitSending = rateLimit({
    windowMs: 60 * 1000,
    limit: 30,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: req => `member-${req.member.id}`,
    handler: () => { throw new HttpError(429, 'You’re sending messages very quickly. Please wait a minute.'); },
  });

  router.get('/', async (req, res) => {
    const { before } = req.query;
    if (before !== undefined && !isId(before)) throw new HttpError(400, 'That isn’t a valid message.');
    const { earlier, messages } = await Message.list(db, req.member.group_id, before);
    res.json({
      earlier,
      messages: messages.map(({ id, member_id: memberId, name, body, sent_at: sentAt }) => ({
        id,
        name,
        body,
        sentAt,
        mine: memberId === req.member.id,
        canDelete: memberId === req.member.id || req.member.is_organizer,
      })),
    });
  });

  router.post('/', limitSending, async (req, res) => {
    const body = typeof req.body?.body === 'string' ? req.body.body.trim() : '';
    // Postgres text can't hold NUL characters.
    if (!body || body.includes('\0')) throw new HttpError(400, 'Write a message first.');
    if (body.length > MAX_LENGTH) {
      throw new HttpError(400, `Please keep messages under ${MAX_LENGTH + 1} characters.`);
    }
    await Message.add(db, req.member, body);
    res.status(204).end();
  });

  router.delete('/:id', async (req, res) => {
    const removed = isId(req.params.id) && await Message.remove(db, req.member, req.params.id);
    if (!removed) throw new HttpError(404, 'We couldn’t find a message of yours to delete.');
    res.status(204).end();
  });

  return router;
}

module.exports = { chatRoutes };

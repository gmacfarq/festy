'use strict';

const cookie = require('cookie');
const express = require('express');
const { rateLimit } = require('express-rate-limit');
const Festival = require('../models/festival');
const Group = require('../models/group');
const { summarizePicks } = require('../services/groupPicks');
const { HttpError } = require('../errors');
const { chatRoutes } = require('./chat');

const MAX_NAME_LENGTH = 40;
const COOKIE_PREFIX = 'festy_group_';
const COOKIE_DAYS = 365;
const LEVELS = ['must', 'maybe', null];

function readName(value, what) {
  const name = typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
  if (!name) throw new HttpError(400, `Please enter ${what}.`);
  if (name.length > MAX_NAME_LENGTH) {
    throw new HttpError(400, `Please keep ${what} under ${MAX_NAME_LENGTH + 1} characters.`);
  }
  return name;
}

const readCookies = req => cookie.parseCookie(req.headers.cookie ?? '');

/**
 * Groups work without accounts. Joining gives the member a secret token, kept in a
 * cookie. Their private link holds the same token, to get back in on another device.
 */
function groupRoutes({ config, db }) {
  const router = express.Router();
  const limitNew = rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: config.maxNewMembersPerHour ?? 60,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: () => { throw new HttpError(429, 'That’s a lot of groups. Please try again in an hour.'); },
  });

  function remember(res, { id, token }) {
    res.cookie(COOKIE_PREFIX + id, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: config.baseUrl.startsWith('https://'),
      maxAge: COOKIE_DAYS * 24 * 60 * 60 * 1000,
    });
  }

  router.get('/', async (req, res) => {
    const tokens = Object.entries(readCookies(req))
      .filter(([name]) => name.startsWith(COOKIE_PREFIX)).map(([, token]) => token);
    res.render('index.html', { groups: tokens.length ? await Group.listForTokens(db, tokens) : [] });
  });

  router.post('/groups', limitNew, async (req, res) => {
    const name = readName(req.body?.name, 'a group name');
    const memberName = readName(req.body?.memberName, 'your name');
    const { festivalId } = req.body;
    const festival = /^\d{1,9}$/.test(festivalId) && await Festival.get(db, festivalId);
    if (!festival) throw new HttpError(404, 'We couldn’t find that festival.');
    const created = await Group.create(db, { festivalId: festival.id, name, memberName });
    remember(res, created);
    res.redirect(303, `/groups/${created.id}`);
  });

  router.route('/join/:invite')
    .all(async (req, res, next) => {
      // Invites and group pages are private, so keep them out of search engines.
      res.set('X-Robots-Tag', 'noindex');
      req.group = await Group.getByInvite(db, req.params.invite);
      if (!req.group) {
        throw new HttpError(404, 'This invite link no longer works. Ask your group for a new one.');
      }
      const token = readCookies(req)[COOKIE_PREFIX + req.group.id];
      const member = token && await Group.getMember(db, token);
      if (member?.group_id === req.group.id) return res.redirect(303, `/groups/${req.group.id}`);
      next();
    })
    .get((req, res) => res.render('join.html', { group: req.group }))
    .post(limitNew, async (req, res) => {
      const joined = await Group.join(db, req.params.invite, readName(req.body?.memberName, 'your name'));
      if (!joined) throw new HttpError(404, 'This invite link no longer works.');
      remember(res, joined);
      res.redirect(303, `/groups/${joined.id}`);
    });

  router.get('/return/:token', async (req, res) => {
    const member = await Group.getMember(db, req.params.token);
    if (!member) throw new HttpError(404, 'This private link no longer works.');
    remember(res, { id: member.group_id, token: req.params.token });
    res.redirect(303, `/groups/${member.group_id}`);
  });

  // Everything below is for members. Others can't tell whether a group exists.
  router.param('groupId', async (req, res, next, groupId) => {
    const token = readCookies(req)[COOKIE_PREFIX + groupId];
    const member = token && await Group.getMember(db, token);
    if (!member || String(member.group_id) !== groupId) {
      throw new HttpError(404, 'You’re not in this group on this device. Open your private link or an invite to get in.');
    }
    req.member = member;
    req.memberToken = token;
    res.set({ 'X-Robots-Tag': 'noindex', 'Cache-Control': 'no-store' });
    next();
  });

  function requireOrganizer(req, res, next) {
    if (req.member.is_organizer) return next();
    throw new HttpError(403, 'Only the group’s organizer can do that.');
  }

  router.get('/groups/:groupId', async (req, res) => {
    const { member } = req;
    const [festival, members, picks] = await Promise.all([
      Festival.get(db, member.festival_id),
      Group.listMembers(db, member.group_id),
      Group.listPicks(db, member.group_id),
    ]);
    res.render('group.html', {
      member,
      members,
      festival,
      ...summarizePicks(festival.artists, picks, member.id),
      inviteUrl: `${config.baseUrl}/join/${member.invite_token}`,
      returnUrl: `${config.baseUrl}/return/${req.memberToken}`,
    });
  });

  router.use('/groups/:groupId/messages', chatRoutes({ db }));

  router.put('/groups/:groupId/picks/:artistId', async (req, res) => {
    const level = req.body?.level;
    if (!LEVELS.includes(level)) throw new HttpError(400, 'Choose must see, maybe, or nothing.');
    const saved = /^\d{1,9}$/.test(req.params.artistId)
      && await Group.setPick(db, req.member, req.params.artistId, level);
    if (!saved) throw new HttpError(404, 'That artist is not on this lineup.');
    res.status(204).end();
  });

  router.post('/groups/:groupId/invite', requireOrganizer, async (req, res) => {
    await Group.resetInvite(db, req.member.group_id);
    res.redirect(303, `/groups/${req.member.group_id}`);
  });

  router.post('/groups/:groupId/members/:memberId/remove', requireOrganizer, async (req, res) => {
    if (!/^\d{1,9}$/.test(req.params.memberId)) throw new HttpError(404, 'We couldn’t find that person.');
    // Without a new invite link, they could walk straight back in.
    await Group.removeMember(db, req.member.group_id, req.params.memberId);
    await Group.resetInvite(db, req.member.group_id);
    res.redirect(303, `/groups/${req.member.group_id}`);
  });

  router.post('/groups/:groupId/leave', async (req, res) => {
    await Group.removeMember(db, req.member.group_id, req.member.id);
    res.clearCookie(COOKIE_PREFIX + req.member.group_id);
    res.redirect(303, '/');
  });

  return router;
}

module.exports = { groupRoutes };

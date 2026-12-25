'use strict';

const crypto = require('node:crypto');
const express = require('express');
const User = require('../models/user');
const { HttpError } = require('../errors');

/** Only allow paths on this site, so /login can't be used to redirect elsewhere. */
function safeReturnPath(value) {
  if (typeof value !== 'string' || !value.startsWith('/')) return '/';
  const url = URL.canParse(value, 'http://festy.invalid') && new URL(value, 'http://festy.invalid');
  return url && url.origin === 'http://festy.invalid' ? url.pathname + url.search : '/';
}

/**
 * Save the session, then redirect. express-session starts sending a redirect before
 * it has saved, so a fast browser could reach the next page still logged out.
 */
async function saveAndRedirect(req, res, url) {
  await new Promise((resolve, reject) => {
    req.session.save(err => (err ? reject(err) : resolve()));
  });
  res.redirect(url);
}

function authRoutes({ db, spotify }) {
  const router = express.Router();

  router.get('/login', async (req, res) => {
    const state = crypto.randomBytes(16).toString('hex');
    req.session.login = { state, returnTo: safeReturnPath(req.query.returnTo) };
    await saveAndRedirect(req, res, spotify.authorizeUrl(state));
  });

  router.get('/auth/spotify/callback', async (req, res) => {
    const { login } = req.session;
    delete req.session.login;
    if (!login || req.query.state !== login.state) {
      throw new HttpError(400, 'That login link has expired. Please try logging in again.');
    }
    // The visitor pressed Cancel on Spotify's page.
    if (req.query.error || typeof req.query.code !== 'string') return res.redirect(login.returnTo);

    const tokens = await spotify.exchangeCode(req.query.code);
    const profile = await spotify.forUser(tokens).me();
    const name = profile.display_name || profile.id;
    const id = await User.upsert(db, { spotifyId: profile.id, name });

    // A new session id, so one planted before login is useless afterwards.
    await new Promise((resolve, reject) => {
      req.session.regenerate(err => (err ? reject(err) : resolve()));
    });
    req.session.user = {
      id,
      name,
      image: profile.images?.[0]?.url,
      profileUrl: profile.external_urls?.spotify,
    };
    req.session.tokens = tokens;
    await saveAndRedirect(req, res, login.returnTo);
  });

  router.post('/logout', (req, res, next) => {
    req.session.destroy(err => (err ? next(err) : res.redirect('/')));
  });

  return router;
}

module.exports = { authRoutes, safeReturnPath };

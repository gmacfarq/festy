'use strict';

const { HttpError } = require('../errors');

/** For pages: send visitors to log in, then back to where they were going. */
function requireLoginPage(req, res, next) {
  if (req.session.user) return next();
  res.redirect(`/login?returnTo=${encodeURIComponent(req.originalUrl)}`);
}

/** For JSON requests. */
function requireLogin(req, res, next) {
  if (req.session.user) return next();
  throw new HttpError(401, 'Please log in with Spotify first.');
}

module.exports = { requireLogin, requireLoginPage };

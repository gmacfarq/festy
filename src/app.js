'use strict';

const path = require('node:path');
const express = require('express');
const session = require('express-session');
const PgSession = require('connect-pg-simple')(session);
const nunjucks = require('nunjucks');
const { HttpError } = require('./errors');
const { requireLoginPage } = require('./middleware/auth');
const { Spotify, SpotifyError, SpotifyLoginExpired } = require('./services/spotify');
const { authRoutes } = require('./routes/auth');
const { festivalRoutes } = require('./routes/festivals');
const { playlistRoutes } = require('./routes/playlists');

const ROOT = path.join(__dirname, '..');
const SESSION_DAYS = 30;

function createApp({ config, db }) {
  const spotify = new Spotify({
    ...config.spotify,
    redirectUri: `${config.baseUrl}/auth/spotify/callback`,
  });
  /** A Spotify client for whoever is logged in, saving refreshed tokens to their session. */
  const userClient = req => spotify.forUser(
    req.session.tokens, tokens => { req.session.tokens = tokens; });

  const app = express();
  const secure = config.baseUrl.startsWith('https://');
  // Behind a TLS-terminating proxy, secure cookies need X-Forwarded-Proto to be trusted.
  if (secure) app.set('trust proxy', 1);
  app.disable('x-powered-by');
  nunjucks.configure(path.join(ROOT, 'views'), { autoescape: true, express: app })
    // Links come from the database; anything but http(s) could run as a script.
    .addFilter('weblink', url => (/^https?:\/\//i.test(url ?? '') ? url : ''));

  app.use(express.static(path.join(ROOT, 'public')));
  app.use(express.json());
  app.use(session({
    store: new PgSession({ pool: db }),
    secret: config.secretKey,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true, sameSite: 'lax', secure, maxAge: SESSION_DAYS * 24 * 60 * 60 * 1000,
    },
  }));
  app.use((req, res, next) => {
    res.locals.user = req.session.user;
    next();
  });

  app.get('/', (req, res) => res.render('index.html'));
  app.get('/feed', (req, res) => res.render('feed.html'));
  app.get('/profile', requireLoginPage, (req, res) => res.render('profile.html'));
  app.use(authRoutes({ db, spotify }));
  app.use('/festivals', festivalRoutes({ db, userClient }));
  app.use('/playlists', playlistRoutes({ db, userClient }));

  app.use(() => { throw new HttpError(404, 'We couldn’t find that page.'); });
  app.use(handleError);
  return app;
}

/** What to tell the user about an error. Unexpected ones are logged and kept vague. */
function describeError(err) {
  if (err instanceof SpotifyLoginExpired) {
    return { status: 401, message: 'Your Spotify login has expired. Please log in again.' };
  }
  if (err instanceof SpotifyError) {
    console.error(err);
    if (err.spotifyStatus === 429) {
      return { status: 503, message: 'Spotify is limiting our requests. Please try again later.' };
    }
    if (err.spotifyStatus === 403) {
      return { status: 403, message: 'Spotify refused. Your account may not be on Festy’s approved list yet.' };
    }
    return { status: 502, message: 'Spotify had a problem. Please try again.' };
  }
  if (err.status >= 400 && err.status < 500) return { status: err.status, message: err.message };
  console.error(err);
  return { status: 500, message: 'Something went wrong on our side.' };
}

function handleError(err, req, res, next) {
  const { status, message } = describeError(err);
  if (err instanceof SpotifyLoginExpired && req.session) {
    delete req.session.user;
    delete req.session.tokens;
    res.locals.user = undefined;
  }
  res.status(status);
  if (req.accepts(['html', 'json']) === 'json') return res.json({ error: message });
  res.render('error.html', { message });
}

module.exports = { createApp };

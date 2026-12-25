'use strict';

const express = require('express');
const Playlist = require('../models/playlist');
const { requireLogin, requireLoginPage } = require('../middleware/auth');
const { HttpError } = require('../errors');
const { SpotifyError } = require('../services/spotify');

function playlistRoutes({ db, userClient }) {
  const router = express.Router();

  router.get('/', requireLoginPage, async (req, res) => {
    res.render('playlists.html', { playlists: await Playlist.listForUser(db, req.session.user.id) });
  });

  router.delete('/:id', requireLogin, async (req, res) => {
    const playlist = /^\d{1,9}$/.test(req.params.id)
      && await Playlist.getForUser(db, req.params.id, req.session.user.id);
    if (!playlist) throw new HttpError(404, 'We couldn’t find that playlist.');
    try {
      await userClient(req).removePlaylist(playlist.spotify_id);
    } catch (err) {
      // Already gone from Spotify, so only our record is left to remove.
      if (!(err instanceof SpotifyError && err.spotifyStatus === 404)) throw err;
    }
    await Playlist.remove(db, playlist.id);
    res.status(204).end();
  });

  return router;
}

module.exports = { playlistRoutes };

'use strict';

const express = require('express');
const Festival = require('../models/festival');
const Playlist = require('../models/playlist');
const { createLineupPlaylist } = require('../services/lineupPlaylist');
const { requireLogin, requireLoginPage } = require('../middleware/auth');
const { loadFestival } = require('../middleware/festival');
const { HttpError } = require('../errors');

const MAX_TRACKS_PER_ARTIST = 10;

/** Match the requested artists to the lineup, rejecting anything malformed. */
function readPicks(body, lineup) {
  if (!Array.isArray(body?.artists) || !body.artists.length) {
    throw new HttpError(400, 'Add at least one artist to the playlist.');
  }
  const byId = new Map(lineup.map(artist => [artist.id, artist]));
  const picks = new Map();
  for (const item of body.artists) {
    const artist = byId.get(item?.id);
    const count = item?.count;
    if (!artist) throw new HttpError(400, 'That artist is not on this lineup.');
    if (!Number.isInteger(count) || count < 1 || count > MAX_TRACKS_PER_ARTIST) {
      throw new HttpError(400, `Pick between 1 and ${MAX_TRACKS_PER_ARTIST} tracks per artist.`);
    }
    picks.set(artist.id, { artist, count });
  }
  return [...picks.values()];
}

function builderRoutes({ db, userClient }) {
  const router = express.Router();
  router.param('id', loadFestival(db));

  router.get('/:id/playlists/new', requireLoginPage, (req, res) => {
    res.render('builder.html', { festival: req.festival });
  });

  router.post('/:id/playlists', requireLogin, async (req, res) => {
    const { festival } = req;
    const picks = readPicks(req.body, festival.artists);
    const name = `${festival.name} Playlist`;
    const { playlist, trackCount, missing } = await createLineupPlaylist(
      db, userClient(req), { name, picks });
    if (!playlist) {
      throw new HttpError(422, 'We couldn’t find any songs on Spotify for those artists.');
    }
    const id = await Playlist.add(db, { userId: req.session.user.id, spotifyId: playlist.id, name });
    res.status(201).json({
      id, url: `https://open.spotify.com/playlist/${playlist.id}`, trackCount, missing,
    });
  });

  /** Show one of your playlists on the festival's public page. */
  router.put('/:id/playlist', requireLogin, async (req, res) => {
    const playlist = await Playlist.getForUser(db, req.body?.playlistId, req.session.user.id);
    if (!playlist) throw new HttpError(404, 'We couldn’t find that playlist.');
    await Festival.setPlaylist(db, req.festival.id, playlist.spotify_id);
    res.status(204).end();
  });

  return router;
}

module.exports = { builderRoutes };

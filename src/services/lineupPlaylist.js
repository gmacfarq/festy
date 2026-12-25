'use strict';

const Artist = require('../models/artist');

const CONCURRENCY = 4;

/** Compare names ignoring case, accents, punctuation and spacing. */
function normalizeName(name) {
  const plain = name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/&/g, 'and').replace(/[^\p{L}\p{N}]/gu, '');
  return plain || name.trim().toLowerCase();
}

function shuffle(items) {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

/** Like Promise.all(items.map(fn)), a few at a time. Stops at the first failure. */
async function mapLimited(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  let failed = false;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length && !failed) {
      const i = next++;
      try {
        results[i] = await fn(items[i]);
      } catch (err) {
        failed = true;
        throw err;
      }
    }
  }));
  return results;
}

/** Quotes inside a search term would end Spotify's field filter early. */
const searchTerm = name => `artist:"${name.replace(/"/g, ' ')}"`;

/** The artist's Spotify id, looked up by exact name when we don't have it yet. */
async function resolveSpotifyId(db, client, artist) {
  if (artist.spotify_id) return artist.spotify_id;
  const wanted = normalizeName(artist.name);
  const matches = await client.search('artist', searchTerm(artist.name));
  const match = matches.find(found => normalizeName(found.name) === wanted);
  if (!match) return null;
  await Artist.setSpotifyId(db, artist.id, match.id);
  return match.id;
}

/**
 * Up to ten of the artist's songs. Spotify removed its top-tracks endpoint, so this
 * uses track search and drops songs that are not by this artist.
 */
async function findTracks(db, client, artist) {
  const cached = await Artist.getCachedTracks(db, artist.id);
  if (cached.length) return cached;

  const spotifyId = await resolveSpotifyId(db, client, artist);
  if (!spotifyId) return [];
  const found = await client.search('track', searchTerm(artist.name));
  const trackIds = found
    .filter(track => track.artists.some(by => by.id === spotifyId))
    .map(track => track.id);
  if (trackIds.length) await Artist.cacheTracks(db, artist.id, trackIds);
  return trackIds;
}

/**
 * Create a playlist from `picks`, a list of { artist, count }.
 * Returns the playlist and the names of artists no songs were found for.
 */
async function createLineupPlaylist(db, client, { name, picks }) {
  const found = await mapLimited(picks, CONCURRENCY, ({ artist }) => findTracks(db, client, artist));

  const chosen = new Set(); // Collaborations can turn up under both artists.
  const missing = [];
  picks.forEach(({ artist, count }, i) => {
    if (!found[i].length) missing.push(artist.name);
    shuffle(found[i].filter(id => !chosen.has(id))).slice(0, count).forEach(id => chosen.add(id));
  });
  if (!chosen.size) return { playlist: null, trackCount: 0, missing };

  const playlist = await client.createPlaylist({ name, description: 'Made with Festy' });
  try {
    await client.addTracks(playlist.id, [...chosen]);
  } catch (err) {
    // Don't leave a half-filled playlist behind.
    await client.removePlaylist(playlist.id).catch(() => {});
    throw err;
  }
  return { playlist, trackCount: chosen.size, missing };
}

module.exports = { createLineupPlaylist, normalizeName, mapLimited };

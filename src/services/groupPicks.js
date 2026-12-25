'use strict';

const POINTS = { must: 2, maybe: 1 };

/**
 * Combine a lineup with a group's picks. Every artist gets who chose what and
 * `mine`, this member's own level. `top` holds the picked artists, best first:
 * a must-see counts twice as much as a maybe, and ties keep the poster's order.
 */
function summarizePicks(artists, picks, memberId) {
  const byArtist = new Map(artists.map(artist => [
    artist.id, { ...artist, must: [], maybe: [], mine: null, score: 0 }]));
  for (const pick of picks) {
    const artist = byArtist.get(pick.artist_id);
    if (!artist) continue;
    artist[pick.level].push(pick.name);
    artist.score += POINTS[pick.level];
    if (pick.member_id === memberId) artist.mine = pick.level;
  }
  const lineup = [...byArtist.values()];
  const top = lineup.filter(artist => artist.score).sort((a, b) => b.score - a.score);
  return { lineup, top };
}

module.exports = { summarizePicks };

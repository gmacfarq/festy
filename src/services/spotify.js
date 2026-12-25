'use strict';

const MAX_RETRIES = 3;
const MAX_WAIT_SECONDS = 10;
const TIMEOUT_MS = 15_000;
// Refresh a little early so a token cannot expire halfway through a request.
const EXPIRY_MARGIN_MS = 60_000;
const SCOPES = ['playlist-modify-public'];

class SpotifyError extends Error {
  constructor(status, message, { reason } = {}) {
    super(message);
    this.name = 'SpotifyError';
    this.spotifyStatus = status;
    this.reason = reason;
  }
}

/** The user has to go through Spotify's login again. */
class SpotifyLoginExpired extends SpotifyError {}

const sleep = seconds => new Promise(resolve => setTimeout(resolve, seconds * 1000));

/** The parts of Spotify's login and Web API that Festy uses. */
class Spotify {
  constructor({ clientId, clientSecret, redirectUri,
    accountsUrl = 'https://accounts.spotify.com', apiUrl = 'https://api.spotify.com/v1' }) {
    Object.assign(this, { clientId, clientSecret, redirectUri, accountsUrl, apiUrl });
  }

  authorizeUrl(state) {
    const params = new URLSearchParams({
      client_id: this.clientId,
      response_type: 'code',
      redirect_uri: this.redirectUri,
      scope: SCOPES.join(' '),
      state,
    });
    return `${this.accountsUrl}/authorize?${params}`;
  }

  exchangeCode(code) {
    return this.#token({ grant_type: 'authorization_code', code, redirect_uri: this.redirectUri });
  }

  /** Refresh tokens stop working six months after login, however often they are used. */
  async refresh(tokens) {
    const fresh = await this.#token({
      grant_type: 'refresh_token', refresh_token: tokens.refreshToken,
    });
    return { ...fresh, refreshToken: fresh.refreshToken ?? tokens.refreshToken };
  }

  async #token(params) {
    const credentials = Buffer.from(`${this.clientId}:${this.clientSecret}`).toString('base64');
    const response = await fetch(`${this.accountsUrl}/api/token`, {
      method: 'POST',
      headers: { Authorization: `Basic ${credentials}` },
      body: new URLSearchParams(params),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      const ErrorType = body.error === 'invalid_grant' ? SpotifyLoginExpired : SpotifyError;
      throw new ErrorType(response.status, `Spotify login failed: ${body.error ?? response.status}`);
    }
    return {
      accessToken: body.access_token,
      refreshToken: body.refresh_token,
      expiresAt: Date.now() + body.expires_in * 1000,
    };
  }

  /** A client for one user. `onTokens` is called with new tokens after a refresh. */
  forUser(tokens, onTokens = () => {}) {
    return new UserClient(this, tokens, onTokens);
  }
}

class UserClient {
  #refreshing = null;

  constructor(spotify, tokens, onTokens) {
    this.spotify = spotify;
    this.tokens = tokens;
    this.onTokens = onTokens;
  }

  /** Requests run in parallel, so they share a single refresh. */
  async #accessToken() {
    if (Date.now() > this.tokens.expiresAt - EXPIRY_MARGIN_MS) {
      this.#refreshing ??= this.spotify.refresh(this.tokens)
        .then(tokens => {
          this.tokens = tokens;
          this.onTokens(tokens);
        })
        .finally(() => { this.#refreshing = null; });
      await this.#refreshing;
    }
    return this.tokens.accessToken;
  }

  async #request(method, path, { query, body } = {}) {
    const url = `${this.spotify.apiUrl}${path}${query ? `?${new URLSearchParams(query)}` : ''}`;

    for (let attempt = 0; ; attempt++) {
      const response = await fetch(url, {
        method,
        headers: {
          Authorization: `Bearer ${await this.#accessToken()}`,
          ...(body && { 'Content-Type': 'application/json' }),
        },
        body: body && JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      const text = await response.text();
      let data;
      try { data = text ? JSON.parse(text) : null; } catch { data = null; }
      if (response.ok) return data;

      const message = data?.error?.message ?? `Spotify answered ${response.status}`;
      const reason = data?.error?.reason ?? data?.reason;
      if (response.status === 401) throw new SpotifyLoginExpired(401, message);

      // A spent quota does not come back within a request, so only retry rate limits.
      const wait = Number(response.headers.get('retry-after')) || 1;
      const retry = response.status === 429 && reason !== 'QUOTA_EXCEEDED'
        && attempt < MAX_RETRIES && wait <= MAX_WAIT_SECONDS;
      if (!retry) throw new SpotifyError(response.status, message, { reason });
      await sleep(wait);
    }
  }

  me() {
    return this.#request('GET', '/me');
  }

  /** Spotify caps search at 10 results. */
  async search(type, q) {
    const data = await this.#request('GET', '/search', { query: { type, q, limit: 10 } });
    return data[`${type}s`].items;
  }

  createPlaylist({ name, description }) {
    return this.#request('POST', '/me/playlists', { body: { name, description, public: true } });
  }

  async addTracks(playlistId, trackIds) {
    for (let i = 0; i < trackIds.length; i += 100) {
      const uris = trackIds.slice(i, i + 100).map(id => `spotify:track:${id}`);
      await this.#request('POST', `/playlists/${playlistId}/items`, { body: { uris } });
    }
  }

  /** Spotify has no real delete: removing a playlist from your library is the equivalent. */
  removePlaylist(playlistId) {
    return this.#request('DELETE', '/me/library', {
      query: { uris: `spotify:playlist:${playlistId}` },
    });
  }
}

module.exports = { Spotify, SpotifyError, SpotifyLoginExpired };

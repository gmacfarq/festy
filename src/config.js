'use strict';

const crypto = require('node:crypto');
require('dotenv').config({ quiet: true });

/**
 * Read settings from the environment, failing early on anything unsafe or missing.
 *
 * Without Spotify credentials this is the public site. With them it is the private
 * playlist maker, which only listens on this computer: Spotify's personal tier is
 * for the owner's own use, not for a public site.
 */
function loadConfig(env = process.env) {
  const production = env.NODE_ENV === 'production';
  const port = Number(env.PORT) || 3000;
  const localUrl = `http://127.0.0.1:${port}`;

  if (Boolean(env.CLIENT_ID) !== Boolean(env.CLIENT_SECRET)) {
    throw new Error('Set both CLIENT_ID and CLIENT_SECRET, or neither. See .env.example.');
  }
  const spotify = env.CLIENT_ID
    ? { clientId: env.CLIENT_ID, clientSecret: env.CLIENT_SECRET } : null;
  if (production && spotify) {
    throw new Error('The public site must not have Spotify credentials. Remove CLIENT_ID and CLIENT_SECRET.');
  }
  if (production && !env.BASE_URL) {
    throw new Error('Missing environment variable: BASE_URL. See .env.example.');
  }

  return {
    port,
    host: spotify ? '127.0.0.1' : undefined,
    baseUrl: spotify ? localUrl : (env.BASE_URL || localUrl).replace(/\/+$/, ''),
    // Signs login sessions, which only the private version has.
    secretKey: env.SECRET_KEY || crypto.randomBytes(32).toString('hex'),
    ...loadDatabaseConfig(env),
    spotify,
  };
}

/** Database settings alone, so scripts can run without Spotify credentials. */
function loadDatabaseConfig(env = process.env) {
  // With neither DATABASE_URL nor PGHOST set, fall back to a local database.
  // With PGHOST set, pg reads PGHOST, PGUSER, PGPASSWORD etc. by itself.
  return {
    databaseUrl: env.DATABASE_URL || (env.PGHOST ? undefined : 'postgres:///festy'),
    databaseCaPath: env.PGSSL_CA,
  };
}

module.exports = { loadConfig, loadDatabaseConfig };

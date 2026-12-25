'use strict';

require('dotenv').config({ quiet: true });

const DEV_SECRET = 'secret-dev';

/** Read settings from the environment, failing early on anything unsafe or missing. */
function loadConfig(env = process.env) {
  const production = env.NODE_ENV === 'production';
  const port = Number(env.PORT) || 3000;

  const config = {
    production,
    port,
    baseUrl: (env.BASE_URL || `http://127.0.0.1:${port}`).replace(/\/+$/, ''),
    secretKey: env.SECRET_KEY || DEV_SECRET,
    ...loadDatabaseConfig(env),
    spotify: {
      clientId: env.CLIENT_ID,
      clientSecret: env.CLIENT_SECRET,
    },
  };

  const missing = [];
  if (!config.spotify.clientId) missing.push('CLIENT_ID');
  if (!config.spotify.clientSecret) missing.push('CLIENT_SECRET');
  if (production && !env.SECRET_KEY) missing.push('SECRET_KEY');
  if (production && !env.BASE_URL) missing.push('BASE_URL');
  if (missing.length) {
    throw new Error(`Missing environment variables: ${missing.join(', ')}. See .env.example.`);
  }

  return config;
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

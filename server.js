'use strict';

const { loadConfig } = require('./src/config');
const { createPool } = require('./src/db');
const { createApp } = require('./src/app');

const config = loadConfig();
const db = createPool(config);

createApp({ config, db }).listen(config.port, config.host, err => {
  if (err) throw err;
  const version = config.spotify ? 'private playlist maker' : 'public site';
  console.log(`Festy (${version}) is running at ${config.baseUrl}`);
});

'use strict';

const { loadConfig } = require('./src/config');
const { createPool } = require('./src/db');
const { createApp } = require('./src/app');

const config = loadConfig();
const db = createPool(config);

createApp({ config, db }).listen(config.port, () => {
  console.log(`Festy is running at ${config.baseUrl}`);
});

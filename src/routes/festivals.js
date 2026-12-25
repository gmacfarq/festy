'use strict';

const express = require('express');
const Festival = require('../models/festival');
const { loadFestival } = require('../middleware/festival');

function festivalRoutes({ db }) {
  const router = express.Router();

  router.param('id', loadFestival(db));

  router.get('/', async (req, res) => {
    const search = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    res.render('festivals.html', { festivals: await Festival.list(db, { search }), search });
  });

  router.get('/:id', (req, res) => {
    res.render('festival.html', { festival: req.festival });
  });

  return router;
}

module.exports = { festivalRoutes };

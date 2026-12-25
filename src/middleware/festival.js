'use strict';

const Festival = require('../models/festival');
const { HttpError } = require('../errors');

/** Load the festival named by a route's :id into req.festival, or answer 404. */
const loadFestival = db => async (req, res, next, id) => {
  // Beyond nine digits an id would overflow Postgres' integer type.
  req.festival = /^\d{1,9}$/.test(id) ? await Festival.get(db, id) : null;
  if (!req.festival) throw new HttpError(404, 'We couldn’t find that festival.');
  next();
};

module.exports = { loadFestival };

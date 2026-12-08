'use strict';

// Delegates all matched API/static/probe routes to the compiled @shopzy/server
// Express handler generated during `npm run build`.
module.exports = require('../server/dist/serverless').default;

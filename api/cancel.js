"use strict";
const handler = require("./index");
module.exports = (req, res) => { const u = new URL(req.url, 'http://x'); req.url = '/api/cancel' + (u.search || ''); return handler(req, res); };

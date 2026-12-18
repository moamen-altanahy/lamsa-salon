'use strict';
// GET /demo - the guided demo, served from the app so it needs no static hosting.
module.exports = async (req, res) => {
  res.statusCode = 200;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(require('../lib/demo-page'));
};

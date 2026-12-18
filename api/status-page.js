'use strict';
// GET /status - the status page, rendered here so it answers as a page on the deployed host.
const { render } = require('../lib/status-page');

module.exports = async (req, res) => {
  try {
    const html = await render('lamsa', 'Lamsa Salon', 'كوافير لمسة');
    res.statusCode = 200;
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(html);
  } catch (e) {
    res.statusCode = 500;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.end('status page failed: ' + String((e && e.message) || e));
  }
};

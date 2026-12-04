const h = require('./index.js');
module.exports = (req, res) => { const u = new URL(req.url, 'http://x'); req.url = '/api/agenda' + (u.search || ''); return h(req, res); };

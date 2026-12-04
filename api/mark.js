const h = require('./index.js');
module.exports = (req, res) => { req.url = '/api/mark'; return h(req, res); };

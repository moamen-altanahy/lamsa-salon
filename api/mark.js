"use strict";
const handler = require("./index");
module.exports = (req, res) => { req.url = '/api/mark'; return handler(req, res); };

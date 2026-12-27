'use strict';
// GET /demo - the guided demo, served from the app so it needs no static hosting.
const demo_page_1 = require("../status/demo-page");
module.exports = async (req, res) => {
    res.statusCode = 200;
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end((0, demo_page_1.page)({
        name: 'Lamsa Salon',
        nameAr: 'كوافير لمسة - عرض تجريبي موجّه',
        repo: 'https://github.com/moamen-altanahy/lamsa-salon'
    }));
};

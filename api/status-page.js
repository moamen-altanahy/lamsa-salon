'use strict';
// GET /status - the status page, rendered here so it answers as a page on the deployed host.
const { render } = require('../lib/status-page');

const CFG = {
  nameEn: 'Lamsa Salon',
  nameAr: 'كوافير لمسة',
  repo: 'https://github.com/moamen-altanahy/lamsa-salon',
  live: 'https://lamsa-salon-delta.vercel.app',
  staging: process.env.STAGING_URL || '',
  audit: { text: 'staff key on the agenda, reports and booking-status routes, write rate limit, booking rules in the database', evidence: 'https://github.com/moamen-altanahy/lamsa-salon/blob/main/lib/hardening.js' },
  // the seeded catalogue is the services and the stylists; counting bookings alone reads zero
  // on a freshly seeded database, which understates what is actually there
  seedQuery: 'select ((select count(*) from services) + (select count(*) from stylists))::int as n',
};

module.exports = async (req, res) => {
  try {
    const html = await render(CFG);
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

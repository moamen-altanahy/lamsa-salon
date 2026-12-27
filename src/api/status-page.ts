'use strict';
// GET /status - the status page, rendered here so it answers as a page on the deployed host.
import { render } from '../status/status-page';
import type { ApiRequest, ApiResponse } from '../lib/hardening';

const CFG = {
  nameEn: 'Lamsa Salon',
  nameAr: 'كوافير لمسة',
  repo: 'https://github.com/moamen-altanahy/lamsa-salon',
  live: 'https://lamsa-salon-delta.vercel.app',
  staging: process.env.STAGING_URL || '',
  // the seeded catalogue is the services and the stylists; counting bookings alone reads zero
  // on a freshly seeded database, which understates what is actually there
  dataPath: '/api/services',
  cacheText: "cache: HTTP 60 s with stale-while-revalidate on the read endpoints",
  auditText: "staff key on the agenda, reports and booking-status routes, write rate limit",
  seedQuery: 'select ((select count(*) from services) + (select count(*) from stylists))::int as n',
};

export = async (req: ApiRequest, res: ApiResponse) => {
  try {
    const html = await render(CFG);
    res.statusCode = 200;
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(html);
  } catch (e) {
    res.statusCode = 500;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.end('status page failed: ' + String((e as Error)?.message || e));
  }
};

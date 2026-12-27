import type { ApiRequest, ApiResponse } from '../lib/hardening';
import handler = require('./index');
export = (req: ApiRequest, res: ApiResponse) => { const u = new URL(req.url, 'http://x'); req.url = '/api/bookings' + (u.search || ''); return handler(req, res); };

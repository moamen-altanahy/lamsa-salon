// Local dev server: serves the static files and routes /api/* exactly like the deployed functions.
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml' };
const apiFor = (name: string) =>
  require(path.join(__dirname, 'api', name + '.js')) as (req: IncomingMessage, res: ServerResponse) => unknown;
const KNOWN: Record<string, string> = { services: 'services', availability: 'availability', agenda: 'agenda', stats: 'stats', bookings: 'bookings', cancel: 'cancel', mark: 'mark' };

http.createServer((req: IncomingMessage, res: ServerResponse) => {
  const u = new URL(req.url || '/', 'http://localhost');
  // /status and /demo are pages the function renders; on Vercel vercel.json rewrites them here,
  // and on a plain Node host (Render) this server has to do the same mapping itself.
  const PAGE = { '/status': 'status-page', '/demo': 'demo-page' }[u.pathname.replace(/\/$/, '')];
  if (PAGE) return apiFor(PAGE)(req, res);
  if (u.pathname.startsWith('/api/')) {
    (req as unknown as { query: Record<string, string> }).query = Object.fromEntries(u.searchParams.entries());
    const name = u.pathname.replace(/^\/api\/?/, '').split('/')[0];
    return apiFor(KNOWN[name] || 'index')(req, res);
  }
  const file = u.pathname === '/' ? '/index.html' : u.pathname;
  const p = path.join(__dirname, file.replace(/\.\./g, ''));
  fs.readFile(p, (err: NodeJS.ErrnoException | null, buf: Buffer) => {
    if (err) { res.statusCode = 404; return res.end('not found'); }
    res.setHeader('Content-Type', TYPES[path.extname(p)] || 'application/octet-stream');
    res.end(buf);
  });
}).listen(process.env.PORT || 3000, () => console.log('http://localhost:' + (process.env.PORT || 3000)));

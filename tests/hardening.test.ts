import * as H from '../src/lib/hardening';
import handler = require('../src/api/index');

function fakeRes() {
  const headers: Record<string, string> = {};
  return {
    headers,
    statusCode: 0,
    body: null as any,
    setHeader(k: string, v: string) { headers[k.toLowerCase()] = v; },
    end(b?: string) { this.body = b ? JSON.parse(b) : null; },
  };
}

function fakeReq(over = {}) {
  // the root now serves the page, so the header tests ask a JSON route instead
  return Object.assign({ method: 'GET', url: '/api/health', headers: {}, socket: { remoteAddress: '10.0.0.1' } }, over || {});
}

function streamReq(chunks, over = {}) {
  const req = Object.assign({ method: 'POST', url: '/api/bookings', headers: { 'content-type': 'application/json' }, socket: { remoteAddress: '10.0.0.2' } }, over || {});
  (req as any)[Symbol.asyncIterator] = async function* () { for (const c of chunks) yield Buffer.from(c); };
  return req;
}

test('every response carries the security headers and a request id', async () => {
  const res = fakeRes();
  await handler(fakeReq(), res as any);
  // health answers 200 with a database and 503 without one; either way the headers and the id are there
  expect(res.statusCode).toBe(res.body.ok ? 200 : 503);
  expect(res.headers['x-content-type-options']).toBe('nosniff');
  expect(res.headers['x-frame-options']).toBe('DENY');
  expect(res.headers['referrer-policy']).toBe('no-referrer');
  expect(res.headers['strict-transport-security']).toMatch(/max-age=/);
  expect(res.headers['content-security-policy']).toMatch(/frame-ancestors 'none'/);
  expect(res.headers['x-request-id']).toMatch(/^[0-9a-f]{32}$/);
  expect(res.body.request_id).toBe(res.headers['x-request-id']);
});

test('an incoming request id is echoed back', async () => {
  const res = fakeRes();
  await handler(fakeReq({ headers: { 'x-request-id': 'abc-123-XYZ' } }), res as any);
  expect(res.headers['x-request-id']).toBe('abc-123-XYZ');
});

test('a malformed request id is replaced, not trusted', async () => {
  const res = fakeRes();
  await handler(fakeReq({ headers: { 'x-request-id': 'no way!' } }), res as any);
  expect(res.headers['x-request-id']).not.toBe('no way!');
  expect(res.headers['x-request-id']).toMatch(/^[0-9a-f]{32}$/);
});

test('its own origin is allowed and a foreign origin is not', async () => {
  const own = fakeRes();
  await handler(fakeReq({ headers: { origin: 'https://lamsa-salon.vercel.app' } }), own as any);
  expect(own.headers['access-control-allow-origin']).toBe('https://lamsa-salon.vercel.app');
  expect(own.headers.vary).toBe('Origin');

  const foreign = fakeRes();
  await handler(fakeReq({ headers: { origin: 'https://evil.example' } }), foreign as any);
  expect(foreign.headers['access-control-allow-origin']).toBe(undefined);
});

test('a write that is not JSON is refused', async () => {
  const res = fakeRes();
  await handler(streamReq(['{}'], { headers: { 'content-type': 'text/plain' } }), res as any);
  expect(res.statusCode).toBe(415);
  expect(res.body.error).toBeTruthy();
});

test('an oversized write is refused instead of buffered', async () => {
  const res = fakeRes();
  await handler(streamReq([JSON.stringify({ pad: 'x'.repeat(9000) })]) as any, res as any);
  expect(res.statusCode).toBe(413);
});

test('repeated writes from one client are rate limited with a Retry-After', async () => {
  const codes = [];
  for (let i = 0; i < 13; i += 1) {
    const res = fakeRes();
    await handler(streamReq(['{}'], { headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.7' } }), res as any);
    codes.push(res.statusCode);
    if (res.statusCode === 429) expect(Number(res.headers['retry-after']) > 0).toBeTruthy();
  }
  expect(codes[0]).toBe(400);
  expect(codes[12]).toBe(429);
});

test('staff screens need the key once LAMSA_ADMIN_KEY is set', async () => {
  process.env.LAMSA_ADMIN_KEY = 'salon-secret';
  try {
    const closed = fakeRes();
    await handler(fakeReq({ url: '/api/stats', headers: {} }), closed as any);
    expect(closed.statusCode).toBe(401);
    expect(closed.body.error).toMatch(/مفتاح/);

    const open = fakeRes();
    await handler(fakeReq({ url: '/api/stats', headers: { 'x-staff-key': 'salon-secret' } }), open as any);
    expect(open.statusCode).not.toBe(401);

    const wrong = fakeRes();
    await handler(fakeReq({ url: '/api/stats', headers: { 'x-staff-key': 'guess' } }), wrong as any);
    expect(wrong.statusCode).toBe(401);
  } finally {
    delete process.env.LAMSA_ADMIN_KEY;
  }
});

test('with no key configured the public demo stays open', async () => {
  delete process.env.LAMSA_ADMIN_KEY;
  expect(H.isStaff(fakeReq({}), null)).toBe(true);
});

test('?section= returns one part of a payload and refuses an unknown one', () => {
  const data = { today: 1, week: [2], top: [3] };
  expect(H.pickSection(data, 'week')).toEqual({ week: [2] });
  expect(H.pickSection(data, '')).toEqual(data);
  expect(() => H.pickSection(data, 'nope')).toThrow(/unknown section/);
});

test('the cache tag is stable for the same payload and changes with it', () => {
  expect(H.etag('a')).toMatch(/^"[0-9a-f]{16}"$/);
  expect(H.etag('{"a":1}')).toBe(H.etag('{"a":1}'));
  expect(H.etag('{"a":1}')).not.toBe(H.etag('{"a":2}'));
});

test('the health answer reports the database state instead of always claiming ok', async () => {
  const res = fakeRes();
  await handler(fakeReq({ url: '/api/health' }), res as any);
  // A unit run may or may not have a database; either way the answer must agree with the check.
  expect(res.body.checks && typeof res.body.checks.db === 'object').toBeTruthy();
  if (res.body.checks.db.ok) {
    expect(res.statusCode).toBe(200);
    expect(res.body.ok).toBe(true);
  } else {
    expect(res.statusCode).toBe(503);
    expect(res.body.ok).toBe(false);
  }
});

test('the status answer carries the CI block and the live check', async () => {
  const res = fakeRes();
  await handler(fakeReq({ url: '/api/ops/status' }), res as any);
  expect(res.statusCode).toBe(200);
  expect(res.body.ci && typeof res.body.ci === 'object').toBeTruthy();
  expect(['ok', 'degraded'].includes(res.body.live.health)).toBeTruthy();
});

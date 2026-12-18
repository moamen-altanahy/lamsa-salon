'use strict';
const test = require('node:test');
const assert = require('node:assert');
const H = require('../lib/hardening');
const handler = require('../api/index.js');

function fakeRes() {
  const headers = {};
  return {
    headers,
    statusCode: 0,
    body: null,
    setHeader(k, v) { headers[k.toLowerCase()] = v; },
    end(b) { this.body = b ? JSON.parse(b) : null; },
  };
}

function fakeReq(over) {
  // the root now serves the page, so the header tests ask a JSON route instead
  return Object.assign({ method: 'GET', url: '/api/health', headers: {}, socket: { remoteAddress: '10.0.0.1' } }, over || {});
}

function streamReq(chunks, over) {
  const req = Object.assign({ method: 'POST', url: '/api/bookings', headers: { 'content-type': 'application/json' }, socket: { remoteAddress: '10.0.0.2' } }, over || {});
  req[Symbol.asyncIterator] = async function* () { for (const c of chunks) yield Buffer.from(c); };
  return req;
}

test('every response carries the security headers and a request id', async () => {
  const res = fakeRes();
  await handler(fakeReq(), res);
  // health answers 200 with a database and 503 without one; either way the headers and the id are there
  assert.equal(res.statusCode, res.body.ok ? 200 : 503);
  assert.equal(res.headers['x-content-type-options'], 'nosniff');
  assert.equal(res.headers['x-frame-options'], 'DENY');
  assert.equal(res.headers['referrer-policy'], 'no-referrer');
  assert.match(res.headers['strict-transport-security'], /max-age=/);
  assert.match(res.headers['content-security-policy'], /frame-ancestors 'none'/);
  assert.match(res.headers['x-request-id'], /^[0-9a-f]{32}$/);
  assert.equal(res.body.request_id, res.headers['x-request-id']);
});

test('an incoming request id is echoed back', async () => {
  const res = fakeRes();
  await handler(fakeReq({ headers: { 'x-request-id': 'abc-123-XYZ' } }), res);
  assert.equal(res.headers['x-request-id'], 'abc-123-XYZ');
});

test('a malformed request id is replaced, not trusted', async () => {
  const res = fakeRes();
  await handler(fakeReq({ headers: { 'x-request-id': 'no way!' } }), res);
  assert.notEqual(res.headers['x-request-id'], 'no way!');
  assert.match(res.headers['x-request-id'], /^[0-9a-f]{32}$/);
});

test('its own origin is allowed and a foreign origin is not', async () => {
  const own = fakeRes();
  await handler(fakeReq({ headers: { origin: 'https://lamsa-salon.vercel.app' } }), own);
  assert.equal(own.headers['access-control-allow-origin'], 'https://lamsa-salon.vercel.app');
  assert.equal(own.headers.vary, 'Origin');

  const foreign = fakeRes();
  await handler(fakeReq({ headers: { origin: 'https://evil.example' } }), foreign);
  assert.equal(foreign.headers['access-control-allow-origin'], undefined);
});

test('a write that is not JSON is refused', async () => {
  const res = fakeRes();
  await handler(streamReq(['{}'], { headers: { 'content-type': 'text/plain' } }), res);
  assert.equal(res.statusCode, 415);
  assert.ok(res.body.error);
});

test('an oversized write is refused instead of buffered', async () => {
  const res = fakeRes();
  await handler(streamReq([JSON.stringify({ pad: 'x'.repeat(9000) })]), res);
  assert.equal(res.statusCode, 413);
});

test('repeated writes from one client are rate limited with a Retry-After', async () => {
  const codes = [];
  for (let i = 0; i < 13; i += 1) {
    const res = fakeRes();
    await handler(streamReq(['{}'], { headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.7' } }), res);
    codes.push(res.statusCode);
    if (res.statusCode === 429) assert.ok(Number(res.headers['retry-after']) > 0);
  }
  assert.equal(codes[0], 400);
  assert.equal(codes[12], 429);
});

test('staff screens need the key once LAMSA_ADMIN_KEY is set', async () => {
  process.env.LAMSA_ADMIN_KEY = 'salon-secret';
  try {
    const closed = fakeRes();
    await handler(fakeReq({ url: '/api/stats', headers: {} }), closed);
    assert.equal(closed.statusCode, 401);
    assert.match(closed.body.error, /مفتاح/);

    const open = fakeRes();
    await handler(fakeReq({ url: '/api/stats', headers: { 'x-staff-key': 'salon-secret' } }), open);
    assert.notEqual(open.statusCode, 401);

    const wrong = fakeRes();
    await handler(fakeReq({ url: '/api/stats', headers: { 'x-staff-key': 'guess' } }), wrong);
    assert.equal(wrong.statusCode, 401);
  } finally {
    delete process.env.LAMSA_ADMIN_KEY;
  }
});

test('with no key configured the public demo stays open', async () => {
  delete process.env.LAMSA_ADMIN_KEY;
  assert.equal(H.isStaff(fakeReq({}), null), true);
});

test('?section= returns one part of a payload and refuses an unknown one', () => {
  const data = { today: 1, week: [2], top: [3] };
  assert.deepEqual(H.pickSection(data, 'week'), { week: [2] });
  assert.deepEqual(H.pickSection(data, ''), data);
  assert.throws(() => H.pickSection(data, 'nope'), /unknown section/);
});

test('the cache tag is stable for the same payload and changes with it', () => {
  assert.match(H.etag('a'), /^"[0-9a-f]{16}"$/);
  assert.equal(H.etag('{"a":1}'), H.etag('{"a":1}'));
  assert.notEqual(H.etag('{"a":1}'), H.etag('{"a":2}'));
});

test('the health answer reports the database state instead of always claiming ok', async () => {
  const res = fakeRes();
  await handler(fakeReq({ url: '/api/health' }), res);
  // A unit run may or may not have a database; either way the answer must agree with the check.
  assert.ok(res.body.checks && typeof res.body.checks.db === 'object');
  if (res.body.checks.db.ok) {
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.ok, true);
  } else {
    assert.equal(res.statusCode, 503);
    assert.equal(res.body.ok, false);
  }
});

test('the status answer carries the CI block and the live check', async () => {
  const res = fakeRes();
  await handler(fakeReq({ url: '/api/ops/status' }), res);
  assert.equal(res.statusCode, 200);
  assert.ok(res.body.ci && typeof res.body.ci === 'object');
  assert.ok(['ok', 'degraded'].includes(res.body.live.health));
});

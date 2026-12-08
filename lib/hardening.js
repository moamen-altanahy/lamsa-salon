'use strict';
// Request plumbing for the API: one place that sets the headers every response carries,
// hands out a request id, keeps one JSON error shape, and limits the writes.
const crypto = require('crypto');

const MAX_BODY_BYTES = 8 * 1024;

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'geolocation=(), camera=(), microphone=()',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
};

// The UI is served from the same origin, so the API only answers its own origin.
const ALLOWED_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$|^https:\/\/lamsa-salon\.vercel\.app$|^https:\/\/moamen-altanahy\.github\.io$/;

function requestId(req) {
  const given = (req && req.headers && (req.headers['x-request-id'] || req.headers['X-Request-Id'])) || '';
  if (typeof given === 'string' && /^[A-Za-z0-9._-]{6,64}$/.test(given)) return given;
  return crypto.randomBytes(16).toString('hex');
}

function clientKey(req) {
  const fwd = req && req.headers && (req.headers['x-forwarded-for'] || req.headers['X-Forwarded-For']);
  return (typeof fwd === 'string' && fwd.split(',')[0].trim()) || (req && req.socket && req.socket.remoteAddress) || 'unknown';
}

function applyHeaders(res, req, rid) {
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
  res.setHeader('X-Request-ID', rid);
  res.setHeader('Vary', 'Origin');
  const origin = (req && req.headers && req.headers.origin) || '';
  if (ALLOWED_ORIGIN.test(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Request-ID, X-Staff-Key');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  }
}

function WindowLimiter(limit, windowMs) {
  this.limit = limit;
  this.windowMs = windowMs;
  this.hits = new Map();
}

WindowLimiter.prototype.check = function check(key) {
  const now = Date.now();
  const entry = this.hits.get(key);
  if (!entry || now - entry.start >= this.windowMs) {
    this.hits.set(key, { start: now, count: 1 });
    return { ok: true, retryAfter: 0 };
  }
  if (entry.count >= this.limit) {
    return { ok: false, retryAfter: Math.ceil((this.windowMs - (now - entry.start)) / 1000) };
  }
  entry.count += 1;
  return { ok: true, retryAfter: 0 };
};

// ?section= returns one part of a payload instead of the whole of it.
function pickSection(data, section) {
  if (!section) return data;
  if (!Object.prototype.hasOwnProperty.call(data, section)) {
    const err = new Error('unknown section; available: ' + Object.keys(data).sort().join(', '));
    err.status = 400;
    throw err;
  }
  return { [section]: data[section] };
}

function etag(body) {
  return '"' + crypto.createHash('sha1').update(String(body)).digest('hex').slice(0, 16) + '"';
}

// A booking form never needs more than a few hundred bytes; anything bigger is refused
// before it is buffered in memory.
async function readBodyLimited(req, maxBytes) {
  const limit = maxBytes || MAX_BODY_BYTES;
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) {
      const err = new Error('body too large');
      err.status = 413;
      throw err;
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

// The staff screens (agenda, daily numbers, marking a booking) carry customer phone
// numbers and change money-bearing records. Setting LAMSA_ADMIN_KEY turns the key check
// on; with no key set the public demo stays open so the panel can be tried.
function staffKey() {
  return String(process.env.LAMSA_ADMIN_KEY || '').trim();
}

function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function isStaff(req, q) {
  const key = staffKey();
  if (!key) return true;
  const header = (req && req.headers && (req.headers['x-staff-key'] || req.headers['X-Staff-Key'])) || '';
  const fromQuery = q && typeof q.get === 'function' ? q.get('key') || '' : '';
  const given = String(header || fromQuery);
  if (!given) return false;
  return safeEqual(given, key);
}

module.exports = {
  applyHeaders, requestId, clientKey, WindowLimiter, pickSection, etag,
  readBodyLimited, isStaff, staffKey, MAX_BODY_BYTES, SECURITY_HEADERS, ALLOWED_ORIGIN,
};

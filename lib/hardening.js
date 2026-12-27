"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.WindowLimiter = exports.ALLOWED_ORIGIN = exports.SECURITY_HEADERS = exports.MAX_BODY_BYTES = void 0;
exports.requestId = requestId;
exports.clientKey = clientKey;
exports.applyHeaders = applyHeaders;
exports.pickSection = pickSection;
exports.etag = etag;
exports.readBodyLimited = readBodyLimited;
exports.staffKey = staffKey;
exports.isStaff = isStaff;
// Request plumbing for the API: one place that sets the headers every response carries,
// hands out a request id, keeps one JSON error shape, and limits the writes.
const node_crypto_1 = __importDefault(require("node:crypto"));
exports.MAX_BODY_BYTES = 8 * 1024;
exports.SECURITY_HEADERS = {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Permissions-Policy': 'geolocation=(), camera=(), microphone=()',
    'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
    'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
};
// The UI is served from the same origin, so the API only answers its own origin.
exports.ALLOWED_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$|^https:\/\/lamsa-salon\.vercel\.app$|^https:\/\/moamen-altanahy\.github\.io$/;
function header(req, name) {
    const value = req.headers ? req.headers[name] || req.headers[name.toLowerCase()] : '';
    return typeof value === 'string' ? value : '';
}
function requestId(req) {
    const given = header(req, 'x-request-id') || header(req, 'X-Request-Id');
    if (/^[A-Za-z0-9._-]{6,64}$/.test(given))
        return given;
    return node_crypto_1.default.randomBytes(16).toString('hex');
}
function clientKey(req) {
    const fwd = header(req, 'x-forwarded-for') || header(req, 'X-Forwarded-For');
    return (fwd && fwd.split(',')[0].trim()) || (req.socket && req.socket.remoteAddress) || 'unknown';
}
function applyHeaders(res, req, rid) {
    for (const [k, v] of Object.entries(exports.SECURITY_HEADERS))
        res.setHeader(k, v);
    res.setHeader('X-Request-ID', rid);
    res.setHeader('Vary', 'Origin');
    const origin = header(req, 'origin');
    if (exports.ALLOWED_ORIGIN.test(origin)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Request-ID, X-Staff-Key');
        res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
    }
}
class WindowLimiter {
    limit;
    windowMs;
    hits = new Map();
    constructor(limit, windowMs) {
        this.limit = limit;
        this.windowMs = windowMs;
    }
    check(key) {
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
    }
}
exports.WindowLimiter = WindowLimiter;
// ?section= returns one part of a payload instead of the whole of it.
function pickSection(data, section) {
    if (!section)
        return data;
    if (!Object.prototype.hasOwnProperty.call(data, section)) {
        throw Object.assign(new Error('unknown section; available: ' + Object.keys(data).sort().join(', ')), {
            status: 400,
        });
    }
    return { [section]: data[section] };
}
function etag(body) {
    return '"' + node_crypto_1.default.createHash('sha1').update(String(body)).digest('hex').slice(0, 16) + '"';
}
// A booking form never needs more than a few hundred bytes; anything bigger is refused
// before it is buffered in memory.
async function readBodyLimited(req, maxBytes) {
    const limit = maxBytes || exports.MAX_BODY_BYTES;
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
        size += chunk.length;
        if (size > limit) {
            throw Object.assign(new Error('body too large'), { status: 413 });
        }
        chunks.push(chunk);
    }
    return Buffer.concat(chunks).toString('utf8');
}
// The staff screens (live board, daily numbers, moving an order) carry customer phone
// numbers and change money-bearing records. Setting LAMSA_ADMIN_KEY turns the key check
// on; with no key set the public demo stays open so the panel can be tried.
function staffKey() {
    return String(process.env.LAMSA_ADMIN_KEY || '').trim();
}
function safeEqual(a, b) {
    const ha = node_crypto_1.default.createHash('sha256').update(String(a)).digest();
    const hb = node_crypto_1.default.createHash('sha256').update(String(b)).digest();
    return node_crypto_1.default.timingSafeEqual(ha, hb);
}
function isStaff(req, q) {
    const key = staffKey();
    if (!key)
        return true;
    const fromHeader = header(req, 'x-staff-key') || header(req, 'X-Staff-Key');
    const fromQuery = q && typeof q.get === 'function' ? q.get('key') || '' : '';
    const given = String(fromHeader || fromQuery);
    if (!given)
        return false;
    return safeEqual(given, key);
}

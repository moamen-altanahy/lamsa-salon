"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || function (mod) {
    if (mod && mod.__esModule) return mod;
    var result = {};
    if (mod != null) for (var k in mod) if (k !== "default" && Object.prototype.hasOwnProperty.call(mod, k)) __createBinding(result, mod, k);
    __setModuleDefault(result, mod);
    return result;
};
const db_1 = require("../lib/db");
// The error sink. The monitoring row asks how many errors this service saw in the last 24 hours, and
// that number has to come from somewhere the service itself writes. The table is created on first
// use, so it exists in a database that was provisioned before the sink did.
let _errorsTableReady = false;
async function ensureErrorTable() {
    if (_errorsTableReady)
        return;
    await (0, db_1.query)(`CREATE TABLE IF NOT EXISTS error_events (
    id bigserial PRIMARY KEY,
    ts timestamptz NOT NULL DEFAULT now(),
    kind text,
    message text,
    url text,
    request_id text
  )`);
    await (0, db_1.query)('CREATE INDEX IF NOT EXISTS error_events_ts_idx ON error_events (ts DESC)');
    _errorsTableReady = true;
}
async function recordError(kind, message, url, rid) {
    try {
        await ensureErrorTable();
        await (0, db_1.query)('INSERT INTO error_events (kind, message, url, request_id) VALUES ($1,$2,$3,$4)', [kind, String(message || '').slice(0, 500), String(url || '').slice(0, 300), rid || null]);
    }
    catch (e) { /* the sink never breaks the answer it describes */ }
}
const S = __importStar(require("../lib/schedule"));
const H = __importStar(require("../lib/hardening"));
const AUTH = __importStar(require("../lib/auth"));
const O = __importStar(require("../lib/observability"));
// Values the health and status answers report, so a run can be tied to a commit.
const APP_NAME = 'lamsa';
const APP_VERSION = process.env.APP_VERSION || '1.2.0';
const STARTED_AT = Date.now();
const A = __importStar(require("../lib/analytics"));
// The staging project's framework preset serves no static files, so the function answers the page
// and its two assets itself. Without this the site root is a 404 while the API looks healthy.
const STATIC = {
    '/': ['index.html', 'text/html; charset=utf-8'],
    '/index.html': ['index.html', 'text/html; charset=utf-8'],
    '/styles.css': ['styles.css', 'text/css; charset=utf-8'],
    '/ui.js': ['ui.js', 'application/javascript; charset=utf-8'],
    // the walkthrough recording that already sits in the repo: a finished asset that was doing nothing
    '/demo/video': ['docs/walkthrough-video.mp4', 'video/mp4'],
};
const staticCache = {};
function serveStatic(pathname, res) {
    const entry = STATIC[pathname];
    if (!entry)
        return false;
    const [file, type] = entry;
    let body;
    try {
        if (!staticCache[file]) {
            staticCache[file] = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', file));
        }
        body = staticCache[file];
    }
    catch (e) {
        res.statusCode = 500;
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.end('static file missing: ' + file);
        return true;
    }
    res.statusCode = 200;
    res.setHeader('Content-Type', type);
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.end(body);
    return true;
}
function json(res, status, body, extra) {
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    if (extra)
        for (const [k, v] of Object.entries(extra))
            res.setHeader(k, v);
    res.end(JSON.stringify(body));
}
// The service list and opening hours barely change, so the browser revalidates it
// instead of downloading it on every visit.
const CACHEABLE = 'public, max-age=60, stale-while-revalidate=300';
function cachedJson(req, res, payload) {
    const body = JSON.stringify(payload);
    const tag = H.etag(body);
    const inm = String((req && req.headers && (req.headers['if-none-match'] || req.headers['If-None-Match'])) || '');
    if (inm && inm.split(',').map((x) => x.trim()).includes(tag)) {
        res.statusCode = 304;
        res.setHeader('ETag', tag);
        res.setHeader('Cache-Control', CACHEABLE);
        res.end();
        return;
    }
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('ETag', tag);
    res.setHeader('Cache-Control', CACHEABLE);
    res.end(body);
}
function fail(res, status, message) { json(res, status, { error: message }); }
function bad(message) { return Object.assign(new Error(message), { status: 400 }); }
async function readBody(req) {
    if (req.body && typeof req.body === 'object')
        return req.body;
    const type = String((req.headers && (req.headers['content-type'] || req.headers['Content-Type'])) || '');
    if (!/^application\/json\b/i.test(type))
        throw Object.assign(new Error('لازم الطلب يتبعت JSON'), { status: 415 });
    const raw = await H.readBodyLimited(req, H.MAX_BODY_BYTES);
    if (!raw)
        return {};
    try {
        return JSON.parse(raw);
    }
    catch (e) {
        throw bad('JSON غير صحيح');
    }
}
function parts(req) {
    const u = new URL(req.url, 'http://localhost');
    const clean = u.pathname.replace(/^\/api\/?/, '').replace(/^index\.js\/?/, '');
    return { path: clean.split('/').filter(Boolean), q: u.searchParams };
}
// الوقت الحالي بتوقيت القاهرة، محسوب كتاريخ + دقيقة من منتصف الليل
function cairoNow() {
    const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
    const p = Object.fromEntries(fmt.formatToParts(new Date()).map(x => [x.type, x.value]));
    return { date: p.year + '-' + p.month + '-' + p.day, minute: Number(p.hour) * 60 + Number(p.minute) };
}
function minutesBetween(fromDate, fromMin, toDate, toMin) {
    const a = Date.parse(fromDate + 'T00:00:00Z');
    const b = Date.parse(toDate + 'T00:00:00Z');
    return Math.round((b - a) / 60000) + (toMin - fromMin);
}
function validDate(d) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(d || '')))
        throw bad('تاريخ غير صحيح');
    if (Number.isNaN(Date.parse(d + 'T00:00:00Z')))
        throw bad('تاريخ غير صحيح');
    return String(d);
}
async function loadServices() {
    const { rows } = await (0, db_1.query)('SELECT id, slug, name_ar, category, duration_min, price, description FROM services ORDER BY id');
    return rows.map(r => ({ ...r, price: Number(r.price) }));
}
async function loadStylists() {
    const { rows } = await (0, db_1.query)('SELECT id, name_ar, role_ar FROM stylists WHERE active ORDER BY id');
    return rows;
}
async function bookingsForDate(date) {
    const { rows } = await (0, db_1.query)('SELECT id, public_id, service_id, stylist_id, booking_date, start_min, end_min, price, customer_name, phone, status FROM bookings WHERE booking_date = $1', [date]);
    return rows.map(r => ({ ...r, booking_date: r.booking_date instanceof Date ? r.booking_date.toISOString().slice(0, 10) : String(r.booking_date).slice(0, 10) }));
}
async function availability(date, serviceId) {
    const d = validDate(date);
    const { rows: svc } = await (0, db_1.query)('SELECT id, name_ar, duration_min, price FROM services WHERE id = $1', [serviceId]);
    if (!svc.length)
        throw bad('الخدمة غير موجودة');
    const service = svc[0];
    const stylists = await loadStylists();
    const bookings = await bookingsForDate(d);
    const now = cairoNow();
    const slots = S.freeSlots({ dateStr: d, durationMin: service.duration_min, bookings, stylistIds: stylists.map(s => s.id) })
        .filter(s => minutesBetween(now.date, now.minute, d, s.minute) >= 30)
        .map(s => ({ ...s, stylists: s.stylists.map(id => ({ id, name: (stylists.find(x => x.id === id) || {}).name_ar })) }));
    return { date: d, open: S.isOpenDay(d), duration_min: service.duration_min, price: Number(service.price), slots, now };
}
async function createBooking(body) {
    const date = validDate(body.date);
    const serviceId = parseInt(body.service_id, 10);
    const startMin = S.parseTime(body.time);
    const name = String(body.customer_name || '').trim();
    const phone = String(body.phone || '').replace(/\s+/g, '');
    if (!serviceId)
        throw bad('اختار الخدمة');
    if (name.length < 2)
        throw bad('اكتب الاسم');
    if (!/^01\d{9}$/.test(phone))
        throw bad('رقم موبايل مصري غير صحيح (11 رقم يبدأ ب 01)');
    if (!S.isOpenDay(date))
        throw bad('الكوافير مغلق يوم الجمعة');
    const { rows: svc } = await (0, db_1.query)('SELECT id, name_ar, duration_min, price FROM services WHERE id = $1', [serviceId]);
    if (!svc.length)
        throw bad('الخدمة غير موجودة');
    const service = svc[0];
    if (!S.fitsInDay(startMin, service.duration_min))
        throw bad('الميعاد خارج مواعيد العمل أو مش كفاية للخدمة');
    const now = cairoNow();
    if (minutesBetween(now.date, now.minute, date, startMin) < 30)
        throw bad('لازم تحجز قبل الميعاد بـ 30 دقيقة على الأقل');
    const client = await (0, db_1.getPool)().connect();
    try {
        await client.query('BEGIN');
        // قفل الكوافيرات عشان مفيش حجزين في نفس الوقت
        const { rows: stylists } = await client.query('SELECT id FROM stylists WHERE active ORDER BY id FOR UPDATE');
        const { rows: existing } = await client.query("SELECT stylist_id, start_min, end_min, status FROM bookings WHERE booking_date = $1 AND status <> 'cancelled'", [date]);
        const wanted = body.stylist_id && body.stylist_id !== 'any' ? parseInt(body.stylist_id, 10) : null;
        let stylistId = null;
        if (wanted) {
            if (S.stylistFree(String(wanted), startMin, service.duration_min, existing))
                stylistId = wanted;
        }
        else {
            const picked = S.pickStylist(stylists.map((s) => String(s.id)), startMin, service.duration_min, existing);
            stylistId = picked === null ? null : Number(picked);
        }
        if (!stylistId)
            throw Object.assign(new Error('الميعاد ده اتحجز، اختار ميعاد تاني'), { status: 409 });
        const { rows: [booking] } = await client.query(`INSERT INTO bookings (public_id, service_id, stylist_id, booking_date, start_min, end_min, price, customer_name, phone, status)
       VALUES ('LM-' || to_char(now() AT TIME ZONE 'Africa/Cairo', 'YYMMDD') || '-' || lpad(nextval('bookings_seq')::text, 4, '0'),
               $1, $2, $3, $4, $5, $6, $7, $8, 'booked') RETURNING *`, [serviceId, stylistId, date, startMin, startMin + service.duration_min, service.price, name, phone]);
        await client.query('COMMIT');
        return { ...booking, booking_date: date, service_name: service.name_ar, time: S.fmt(startMin) };
    }
    catch (e) {
        await client.query('ROLLBACK');
        throw e;
    }
    finally {
        client.release();
    }
}
async function myBookings(phone) {
    if (!/^01\d{9}$/.test(String(phone || '')))
        throw bad('رقم موبايل غير صحيح');
    const { rows } = await (0, db_1.query)(`SELECT b.*, s.name_ar AS service_name, st.name_ar AS stylist_name
     FROM bookings b JOIN services s ON s.id = b.service_id JOIN stylists st ON st.id = b.stylist_id
     WHERE b.phone = $1 ORDER BY b.booking_date DESC, b.start_min DESC LIMIT 30`, [phone]);
    const now = cairoNow();
    return rows.map(r => ({
        ...r,
        booking_date: String(r.booking_date).slice(0, 10),
        time: S.fmt(r.start_min),
        cancellable: r.status === 'booked' && minutesBetween(now.date, now.minute, String(r.booking_date).slice(0, 10), r.start_min) >= S.CANCEL_HOURS * 60
    }));
}
async function cancelBooking(body) {
    const id = String(body.public_id || '').trim();
    const phone = String(body.phone || '').replace(/\s+/g, '');
    const { rows } = await (0, db_1.query)('SELECT * FROM bookings WHERE public_id = $1', [id]);
    if (!rows.length)
        throw Object.assign(new Error('مفيش حجز بالرقم ده'), { status: 404 });
    const b = rows[0];
    if (b.phone !== phone)
        throw Object.assign(new Error('رقم الموبايل مش مطابق للحجز'), { status: 403 });
    if (b.status !== 'booked')
        throw Object.assign(new Error('الحجز مش قابل للإلغاء (الحالة: ' + b.status + ')'), { status: 409 });
    const now = cairoNow();
    const dateStr = String(b.booking_date).slice(0, 10);
    if (minutesBetween(now.date, now.minute, dateStr, b.start_min) < S.CANCEL_HOURS * 60) {
        throw Object.assign(new Error('الإلغاء المجاني متاح حتى ' + S.CANCEL_HOURS + ' ساعات قبل الميعاد'), { status: 409 });
    }
    const { rows: [updated] } = await (0, db_1.query)("UPDATE bookings SET status = 'cancelled' WHERE id = $1 RETURNING *", [b.id]);
    return { ...updated, booking_date: dateStr };
}
async function markBooking(body) {
    const id = String(body.public_id || '').trim();
    const status = String(body.status || '');
    if (!['done', 'no_show'].includes(status))
        throw bad('حالة غير صحيحة');
    const { rows } = await (0, db_1.query)('SELECT * FROM bookings WHERE public_id = $1', [id]);
    if (!rows.length)
        throw Object.assign(new Error('مفيش حجز بالرقم ده'), { status: 404 });
    if (rows[0].status !== 'booked')
        throw Object.assign(new Error('الحجز مش في حالة محجوز'), { status: 409 });
    const { rows: [updated] } = await (0, db_1.query)('UPDATE bookings SET status = $1 WHERE id = $2 RETURNING *', [status, rows[0].id]);
    return updated;
}
async function agenda(date) {
    const d = validDate(date);
    const { rows } = await (0, db_1.query)(`SELECT b.public_id, b.start_min, b.end_min, b.status, b.customer_name, b.phone, b.price,
            s.name_ar AS service_name, st.name_ar AS stylist_name, b.stylist_id
     FROM bookings b JOIN services s ON s.id = b.service_id JOIN stylists st ON st.id = b.stylist_id
     WHERE b.booking_date = $1 ORDER BY b.start_min, b.stylist_id`, [d]);
    const stylists = await loadStylists();
    const bookings = await bookingsForDate(d);
    const u = A.groupUtilization(bookings, stylists.map(s => s.id), d);
    return {
        date: d,
        open: S.isOpenDay(d),
        stylists: stylists.map(s => ({ ...s, utilization: u.byStylist[s.id] || 0 })),
        bookings: rows.map(r => ({ ...r, time: S.fmt(r.start_min), end_time: S.fmt(r.end_min), price: Number(r.price) }))
    };
}
async function stats() {
    const now = cairoNow();
    const stylists = await loadStylists();
    const stylistIds = stylists.map(s => s.id);
    // Four independent reads go out together instead of one after another.
    const [todayQ, weekQ, topQ, dayBookings] = await Promise.all([
        (0, db_1.query)(`SELECT COUNT(*) FILTER (WHERE status = 'booked')::int AS booked,
              COUNT(*) FILTER (WHERE status = 'cancelled')::int AS cancelled,
              COUNT(*) FILTER (WHERE status = 'no_show')::int AS no_show,
              COUNT(*) FILTER (WHERE status = 'done')::int AS done,
              COALESCE(SUM(price) FILTER (WHERE status IN ('booked','done')), 0)::numeric(12,2) AS expected_revenue
       FROM bookings WHERE booking_date = $1`, [now.date]),
        (0, db_1.query)(`SELECT to_char(booking_date, 'MM-DD') AS day, COUNT(*)::int AS bookings, COALESCE(SUM(price),0)::numeric(12,2) AS revenue
       FROM bookings WHERE booking_date >= $1::date AND booking_date < $1::date + interval '7 days' AND status IN ('booked','done')
       GROUP BY 1 ORDER BY 1`, [now.date]),
        (0, db_1.query)(`SELECT s.name_ar AS name, COUNT(*)::int AS bookings, COALESCE(SUM(b.price),0)::numeric(12,2) AS revenue
       FROM bookings b JOIN services s ON s.id = b.service_id
       WHERE b.booking_date >= $1::date - interval '30 days' AND b.status IN ('booked','done')
       GROUP BY 1 ORDER BY bookings DESC LIMIT 5`, [now.date]),
        bookingsForDate(now.date),
    ]);
    const u = A.groupUtilization(dayBookings, stylistIds, now.date);
    return {
        date: now.date,
        today: todayQ.rows[0],
        utilization: u.total,
        stylists: stylists.map(s => ({ name: s.name_ar, utilization: u.byStylist[s.id] || 0 })),
        week: weekQ.rows,
        top: topQ.rows
    };
}
// Booking is the route an abuser would hammer, so it gets its own tighter budget.
const bookingLimiter = new H.WindowLimiter(Number(process.env.BOOKING_THROTTLE_LIMIT || 5), Number(process.env.THROTTLE_TTL_MS || 60000));
const writeLimiter = new H.WindowLimiter(Number(process.env.THROTTLE_LIMIT || 12), Number(process.env.THROTTLE_TTL_MS || 60 * 1000));
const STAFF_ROUTES = ['agenda', 'stats', 'mark'];
// One row per create, update and delete of a business object: who, what, which record, when,
// from where, and with which request id. Read through the staff key only, never edited by a route.
// The log's table has to exist before the first write or read, even on a database that was
// seeded without it; the check runs once per process.
let auditReady = null;
function ensureAudit() {
    if (!auditReady) {
        auditReady = (0, db_1.query)(`CREATE TABLE IF NOT EXISTS audit_log (
  id bigserial PRIMARY KEY,
  at timestamptz NOT NULL DEFAULT now(),
  actor text NOT NULL,
  action text NOT NULL,
  entity text NOT NULL,
  entity_id text NOT NULL,
  ip text,
  request_id text,
  detail jsonb)`).catch((e) => {
            auditReady = null;
            throw e;
        });
    }
    return auditReady;
}
async function audit(actor, action, entity, entityId, req, rid, detail) {
    try {
        await ensureAudit();
        await (0, db_1.query)('INSERT INTO audit_log (actor, action, entity, entity_id, ip, request_id, detail) VALUES ($1,$2,$3,$4,$5,$6,$7)', [actor, action, entity, String(entityId), H.clientKey(req), rid, detail ? JSON.stringify(detail) : null]);
    }
    catch (e) {
        console.error('audit write failed ' + rid + ' ' + (e?.message || e));
    }
}
// Readiness: the database is checked on every call, so a green dot means the dependency answers.
async function health(res, rid) {
    const checks = {};
    const t = Date.now();
    try {
        await (0, db_1.query)('select 1');
        checks.db = { ok: true, ms: Date.now() - t };
    }
    catch (e) {
        checks.db = { ok: false, ms: Date.now() - t, error: String(e?.message || e).slice(0, 160) };
    }
    const ok = Object.values(checks).every((c) => c.ok);
    return json(res, ok ? 200 : 503, {
        ok, status: ok ? 'ok' : 'degraded', app: APP_NAME, version: APP_VERSION,
        commit: process.env.VERCEL_GIT_COMMIT_SHA || process.env.RENDER_GIT_COMMIT || process.env.GIT_COMMIT || 'dev',
        uptimeSeconds: Math.round((Date.now() - STARTED_AT) / 1000),
        checks, request_id: rid,
    });
}
// The numbers on /status come from status.json, which CI writes from the run's own output.
function ciStatus() {
    try {
        const file = require('node:path').join(__dirname, '..', 'status.json');
        return JSON.parse(require('node:fs').readFileSync(file, 'utf8'));
    }
    catch (e) {
        return { generated: false, note: 'written by CI, never by hand' };
    }
}
async function opsStatus(res, rid) {
    const t = Date.now();
    let db = { ok: true, ms: null };
    try {
        await (0, db_1.query)('select 1');
        db = { ok: true, ms: Date.now() - t };
    }
    catch (e) {
        db = { ok: false, ms: Date.now() - t, error: String(e?.message || e).slice(0, 160) };
    }
    // The 24-hour error count, from the table the app writes: published so anything can read it, not
    // just the page that renders it.
    let errors24h = null;
    let errors24hNote = null;
    await ensureErrorTable().catch((e) => { errors24hNote = 'the sink table could not be created: ' + String(e?.message || e).slice(0, 140); });
    try {
        const r = await (0, db_1.query)("select count(*)::int as n from error_events where ts > now() - interval '24 hours'");
        errors24h = r.rows[0] ? Number(r.rows[0].n) : null;
    }
    catch (e) {
        errors24h = null;
        // A null with no explanation reads the same as a number nobody checked: say why.
        errors24hNote = 'the count could not be read: ' + String(e?.message || e).slice(0, 140);
    }
    return json(res, 200, {
        ci: ciStatus(),
        live: {
            checkedAt: new Date().toISOString(),
            health: db.ok ? 'ok' : 'degraded',
            dbMs: db.ms,
            uptimeSeconds: Math.round((Date.now() - STARTED_AT) / 1000),
            commit: process.env.VERCEL_GIT_COMMIT_SHA || process.env.RENDER_GIT_COMMIT || process.env.GIT_COMMIT || 'dev',
            region: process.env.VERCEL_REGION || null,
            errors24h: errors24h,
            errors24hNote: errors24hNote,
            latency: O.latencySummary(),
            request_id: rid,
        },
    });
}
async function handle(req, res) {
    {
        const url0 = new URL(req.url, 'http://localhost');
        if ((req.method === 'GET' || req.method === 'HEAD') && serveStatic(url0.pathname, res))
            return;
    }
    const rid = H.requestId(req);
    H.applyHeaders(res, req, rid);
    const { path, q } = parts(req);
    const method = req.method || 'GET';
    if (method === 'OPTIONS')
        return json(res, 204, {});
    try {
        if (!path.length)
            return json(res, 200, { ok: true, app: APP_NAME, version: APP_VERSION, request_id: rid });
        if (path[0] === 'health')
            return health(res, rid);
        if (path[0] === 'ops')
            return opsStatus(res, rid);
        if (method === 'POST') {
            const gate = writeLimiter.check(H.clientKey(req));
            if (!gate.ok) {
                res.setHeader('Retry-After', String(gate.retryAfter));
                return fail(res, 429, 'عدد المحاولات كبير، استنى ' + gate.retryAfter + ' ثانية وجرب تاني');
            }
        }
        if (STAFF_ROUTES.includes(path[0]) && !H.isStaff(req, q)) {
            return fail(res, 401, 'محتاج مفتاح الكوافير (X-Staff-Key)');
        }
        if (path[0] === 'services' && method === 'GET') {
            return cachedJson(req, res, { services: await loadServices(), stylists: await loadStylists(), hours: { open: S.OPEN_MIN, close: S.CLOSE_MIN, grid: S.GRID_MIN, buffer: S.BUFFER_MIN, closed_weekday: 5, cancel_hours: S.CANCEL_HOURS } });
        }
        if (path[0] === 'availability' && method === 'GET')
            return json(res, 200, await availability(String(q.get('date') || ''), String(q.get('service_id') || '')));
        if (path[0] === 'agenda' && method === 'GET')
            return json(res, 200, await agenda(q.get('date')));
        if (path[0] === 'limits' && method === 'GET') {
            // The limits the app enforces, read from the database the seed fills; the configuration is the
            // fallback for a database that has not been seeded, and the answer says which one answered.
            let rows = [];
            try {
                ({ rows } = await (0, db_1.query)('SELECT key, value, note_ar, note_en FROM company_limits ORDER BY key'));
            }
            catch (e) {
                rows = [];
            }
            if (rows.length)
                return cachedJson(req, res, { source: 'database', limits: rows });
            return cachedJson(req, res, { source: 'configuration', limits: [
                    { key: 'open_min', value: S.OPEN_MIN, note_en: 'first slot of the day' },
                    { key: 'close_min', value: S.CLOSE_MIN, note_en: 'last slot of the day' },
                    { key: 'cancel_hours', value: S.CANCEL_HOURS, note_en: 'free cancellation window in hours' }
                ] });
        }
        if (path[0] === 'stats' && method === 'GET')
            return json(res, 200, H.pickSection(await stats(), q.get('section')));
        if (path[0] === 'audit' && method === 'GET') {
            // fail closed: with no staff key configured isStaff says yes to everyone, which is fine for
            // the kitchen board and not fine for the audit log
            if (!H.staffKey() || !H.isStaff(req, q))
                return fail(res, 401, 'سجل التدقيق للمسؤولين بس (X-Staff-Key)');
            await ensureAudit();
            const { rows } = await (0, db_1.query)('SELECT at, actor, action, entity, entity_id, ip, request_id, detail FROM audit_log ORDER BY at DESC LIMIT 50');
            return json(res, 200, { entries: rows });
        }
        if (path[0] === 'bookings' && method === 'GET')
            return json(res, 200, { bookings: await myBookings(q.get('phone')) });
        if (path[0] === 'bookings' && method === 'POST') {
            const gate = bookingLimiter.check('booking:' + H.clientKey(req));
            if (!gate.ok) {
                res.setHeader('Retry-After', String(gate.retryAfter));
                return fail(res, 429, 'عدد الحجوزات كبير، استنى ' + gate.retryAfter + ' ثانية وجرب تاني');
            }
            const booking = await createBooking(await readBody(req));
            await audit('customer', 'create', 'booking', booking.public_id, req, rid, { service: booking.service_id, date: booking.date, time: booking.time });
            const token = AUTH.sign({ kind: 'booking', id: booking.public_id });
            return json(res, 201, { booking, token });
        }
        if (path[0] === 'cancel' && method === 'POST') {
            const body = await readBody(req);
            // A booking can be cancelled by the customer who holds its token, or by the salon's staff key.
            const token = String(req.headers['x-booking-token'] || body.token || '');
            if (!AUTH.owns(token, 'booking', String(body.public_id)) && !H.isStaff(req, q)) {
                return fail(res, 403, 'الحجز ده مش بتاعك');
            }
            const booking = await cancelBooking(body);
            await audit(token ? 'customer' : 'staff', 'cancel', 'booking', String(body.public_id), req, rid, undefined);
            return json(res, 200, { booking });
        }
        if (path[0] === 'mark' && method === 'POST') {
            const body = await readBody(req);
            const booking = await markBooking(body);
            await audit('staff', 'update', 'booking', String(body.public_id), req, rid, { to: body.status });
            return json(res, 200, { booking });
        }
        return fail(res, 404, 'المسار غير موجود');
    }
    catch (e) {
        const status = e.status || 500;
        if (status === 500) {
            console.error('[' + rid + '] ' + method + ' ' + (req.url || '') + ' ' + ((e && e.stack) || e));
            await recordError('server', String(e?.message || e), req.url || '', rid);
            return fail(res, 500, 'حصل خطأ في السيرفر، جرب تاني (رقم الطلب: ' + rid + ')');
        }
        return fail(res, status, String(e.message));
    }
}
;
// One place that opens and closes every request: the access log line carries the same
// request id the response returns, so a slow call and a user's error report join up.
async function handler(req, res) {
    const startedAt = process.hrtime.bigint();
    const rid = H.requestId(req);
    if (!req.headers['x-request-id'])
        req.headers['x-request-id'] = rid;
    if (typeof res.on === 'function')
        res.on('finish', () => O.accessLog(req, res, rid, startedAt));
    return handle(req, res);
}
module.exports = handler;

// End-to-end suite for the deployed shape of the app, against a real Postgres: booking, the
// double-booking guard, cancel, the staff permission and the write limiter.
const base = (process.argv[2] || process.env.E2E_BASE || 'http://127.0.0.1:3114').replace(/\/$/, '');
const staffKey = process.env.LAMSA_ADMIN_KEY || '';
let passed = 0;
let failed = 0;

async function test(name, fn) {
  try { await fn(); passed++; console.log('PASS ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + ' :: ' + ((e && e.message) || e)); }
}
async function call(path, options = {}) {
  const headers = Object.assign({ 'Content-Type': 'application/json' }, options.headers || {});
  const res = await fetch(base + path, Object.assign({}, options, { headers }));
  const body = await res.json().catch(() => ({}));
  return { status: res.status, body, headers: res.headers };
}
function nextOpenDay() {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const start = new Date(today + 'T12:00:00Z');
  for (let i = 1; i <= 10; i++) {
    const d = new Date(start.getTime() + i * 86400000);
    if (d.getUTCDay() !== 5) return d.toISOString().slice(0, 10);
  }
  throw new Error('no open day found');
}

let service;
let date;
let slot;
let bookingId;
let ownerToken;
let bookedStylistId;

await test('health answers 200 with the database check', async () => {
  const r = await call('/api/health');
  if (r.status !== 200) throw new Error('status ' + r.status + ' ' + JSON.stringify(r.body));
  if (r.body.checks.db.ok !== true) throw new Error('db check failing');
  if (!r.headers.get('x-request-id')) throw new Error('no request id');
});

await test('status endpoint carries the CI numbers and the live check', async () => {
  const r = await call('/api/ops/status');
  if (r.status !== 200 || !r.body.ci) throw new Error('shape');
  if (r.body.live.health !== 'ok') throw new Error('live ' + r.body.live.health);
});

await test('services and opening hours are returned', async () => {
  const r = await call('/api/services');
  if (r.status !== 200) throw new Error('status ' + r.status);
  if (!Array.isArray(r.body.services) || !r.body.services.length) throw new Error('no services');
  if (!r.body.hours || typeof r.body.hours.grid !== 'number') throw new Error('no hours');
  service = r.body.services[0];
});

await test('availability lists slots for an open day', async () => {
  date = nextOpenDay();
  const r = await call('/api/availability?date=' + date + '&service_id=' + service.id);
  if (r.status !== 200) throw new Error('status ' + r.status + ' ' + JSON.stringify(r.body));
  const slots = r.body.slots || [];
  if (!slots.length) throw new Error('no slots for ' + date);
  const first = slots[0];
  // A slot carries its start as minutes from midnight; the booking body wants HH:MM.
  slot = typeof first === 'string' ? first
    : (first.time || (typeof first.minute === 'number'
        ? String(Math.floor(first.minute / 60)).padStart(2, '0') + ':' + String(first.minute % 60).padStart(2, '0')
        : first.start));
});

await test('a booking is stored', async () => {
  const r = await call('/api/bookings', {
    method: 'POST',
    body: JSON.stringify({ service_id: service.id, date, time: slot, customer_name: 'اختبار آلي', phone: '01000000000', stylist_id: 'any' }),
  });
  if (r.status !== 201) throw new Error('status ' + r.status + ' ' + JSON.stringify(r.body));
  bookingId = r.body.booking.public_id; bookedStylistId = r.body.booking.stylist_id;
  ownerToken = r.body.token;
  if (!ownerToken) throw new Error('no token issued with the booking');
  if (!bookingId) throw new Error('no public id');
});

await test('the same slot cannot be booked twice', async () => {
  const r = await call('/api/bookings', {
    method: 'POST',
    body: JSON.stringify({ service_id: service.id, date, time: slot, customer_name: 'اختبار آلي', phone: '01000000001', stylist_id: bookedStylistId }),
  });
  if (r.status < 400) throw new Error('second booking was accepted: ' + r.status);
});

await test('my bookings lists the booking by phone', async () => {
  const r = await call('/api/bookings?phone=01000000000');
  if (r.status !== 200) throw new Error('status ' + r.status);
  if (!r.body.bookings.some((b) => b.public_id === bookingId)) throw new Error('booking not listed');
});

await test("another customer cannot cancel someone else's booking", async () => {
  const other = await call('/api/bookings', {
    method: 'POST',
    body: JSON.stringify({ service_id: service.id, date, time: slot, customer_name: 'عميل تاني', phone: '01000000002', stylist_id: 'any' }),
  });
  const otherToken = other.body && other.body.token;
  if (!otherToken) throw new Error('no token for the second booking');
  const r = await call('/api/cancel', { method: 'POST', headers: { 'X-Booking-Token': otherToken }, body: JSON.stringify({ public_id: bookingId, phone: '01000000000' }) });
  if (r.status !== 403) throw new Error('status ' + r.status + ' (expected a refusal)');
});

await test('the audit log is refused without the staff key', async () => {
  const r = await call('/api/audit');
  if (r.status !== 401) throw new Error('status ' + r.status);
});

await test('the audit log records the booking, with who and which record', async () => {
  const r = await call('/api/audit', { headers: staffKey ? { 'X-Staff-Key': staffKey } : {} });
  if (r.status !== 200) throw new Error('status ' + r.status);
  const entries = r.body.entries || [];
  const created = entries.find((e) => e.entity === 'booking' && e.entity_id === bookingId && e.action === 'create');
  if (!created) throw new Error('no create row for the booking');
  if (!created.request_id) throw new Error('audit row has no request id');
  console.log('SECURITY: refusal proven and audit row present');
});

await test('a bad phone number is refused', async () => {
  const r = await call('/api/bookings', {
    method: 'POST',
    body: JSON.stringify({ service_id: service.id, date, time: slot, customer_name: 'اختبار', phone: '12' }),
  });
  if (r.status !== 400) throw new Error('status ' + r.status);
});

if (staffKey) {
  await test('the agenda refuses a caller without the staff key', async () => {
    const r = await call('/api/agenda?date=' + date);
    if (r.status !== 401) throw new Error('status ' + r.status);
  });
  await test('the agenda answers with the staff key', async () => {
    const r = await call('/api/agenda?date=' + date, { headers: { 'X-Staff-Key': staffKey } });
    if (r.status !== 200) throw new Error('status ' + r.status);
  });
}

await test('a booking can be cancelled by its owner', async () => {
  const r = await call('/api/cancel', { method: 'POST', headers: { 'X-Booking-Token': ownerToken }, body: JSON.stringify({ public_id: bookingId, phone: '01000000000' }) });
  if (r.status !== 200) throw new Error('status ' + r.status + ' ' + JSON.stringify(r.body));
});

await test('cancelling someone else booking is refused', async () => {
  const r = await call('/api/cancel', { method: 'POST', headers: { 'X-Booking-Token': ownerToken }, body: JSON.stringify({ public_id: bookingId, phone: '01000000009' }) });
  if (r.status < 400) throw new Error('accepted: ' + r.status);
});

await test('an unknown route answers 404', async () => {
  const r = await call('/api/nothing-here');
  if (r.status !== 404) throw new Error('status ' + r.status);
});

await test('the write limiter answers 429 once the budget is spent', async () => {
  for (let i = 0; i < 10; i++) {
    const r = await call('/api/bookings', { method: 'POST', body: JSON.stringify({ service_id: service.id, date, time: slot, customer_name: 'اختبار', phone: '12' }) });
    if (r.status === 429) {
      if (!r.headers.get('retry-after')) throw new Error('429 without Retry-After');
      return;
    }
  }
  throw new Error('no 429 after the budget');
});

await test('the site root serves the page, not a 404', async () => {
  // a staging project on the node preset serves no static files, so the function answers the root
  const res = await fetch(base + '/');
  const body = await res.text();
  if (res.status !== 200) throw new Error('status ' + res.status);
  if (!/text\/html/.test(res.headers.get('content-type') || '')) throw new Error('content-type ' + res.headers.get('content-type'));
  if (!/<(!doctype|html)/i.test(body)) throw new Error('not a page');
});

await test('the audit route is reachable and refuses without the key', async () => {
  // a 404 here would mean the host's router never reached the function, which is not a refusal
  const r = await call('/api/audit');
  if (r.status !== 401) throw new Error('audit answered ' + r.status);
});

await test('the ops status route is reachable', async () => {
  const r = await call('/api/ops/status');
  if (r.status !== 200) throw new Error('ops/status answered ' + r.status);
});

console.log(`RESULT: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);

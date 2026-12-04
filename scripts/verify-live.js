// End-to-end check for Lamsa: services -> availability -> book -> conflict -> my bookings -> cancel -> agenda -> stats.
const base = (process.argv[2] || 'http://localhost:3114').replace(/\/$/, '');
const assert = require('node:assert');

async function call(path, options) {
  const res = await fetch(base + path, Object.assign({ headers: { 'Content-Type': 'application/json' } }, options || {}));
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}
async function ok(path, options) {
  const r = await call(path, options);
  if (r.status >= 400) throw new Error(path + ' -> ' + r.status + ' ' + JSON.stringify(r.data));
  return r.data;
}
function nextOpenDay() {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const base = new Date(today + 'T12:00:00Z');
  for (let i = 1; i <= 10; i++) {
    const d = new Date(base.getTime() + i * 86400000);
    if (d.getUTCDay() !== 5) return d.toISOString().slice(0, 10);
  }
  throw new Error('no open day');
}

(async () => {
  const health = await ok('/api/health');
  assert.equal(health.ok, true);
  const cfg = await ok('/api/services');
  assert.equal(cfg.services.length, 10, 'expected 10 services, got ' + cfg.services.length);
  assert.equal(cfg.stylists.length, 3, 'expected 3 stylists');
  const service = cfg.services.find(s => s.duration_min === 45);
  const day = nextOpenDay();
  const av = await ok('/api/availability?date=' + day + '&service_id=' + service.id);
  assert.ok(av.open, 'day should be open');
  assert.ok(av.slots.length > 0, 'slots should exist');
  const slot = av.slots[0];

  const first = await ok('/api/bookings', { method: 'POST', body: JSON.stringify({ service_id: service.id, stylist_id: slot.stylists[0].id, date: day, time: slot.time, customer_name: 'اختبار آلي', phone: '01000000001' }) });
  assert.equal(first.booking.status, 'booked');
  assert.equal(first.booking.end_min - first.booking.start_min, 45, 'end_min should be start + duration');
  console.log('booked', first.booking.public_id, day, slot.time, 'with stylist', slot.stylists[0].id);

  const clash = await call('/api/bookings', { method: 'POST', body: JSON.stringify({ service_id: service.id, stylist_id: slot.stylists[0].id, date: day, time: slot.time, customer_name: 'تاني', phone: '01000000002' }) });
  assert.equal(clash.status, 409, 'double booking on the same stylist must be rejected, got ' + clash.status);

  const other = await ok('/api/bookings', { method: 'POST', body: JSON.stringify({ service_id: service.id, stylist_id: 'any', date: day, time: slot.time, customer_name: 'تالت', phone: '01000000003' }) });
  assert.notEqual(other.booking.stylist_id, slot.stylists[0].id, 'any should pick a different stylist');

  const mine = await ok('/api/bookings?phone=01000000001');
  assert.ok(mine.bookings.some(b => b.public_id === first.booking.public_id), 'my bookings should include it');

  const av2 = await ok('/api/availability?date=' + day + '&service_id=' + service.id);
  assert.ok(av2.slots.length < av.slots.length || av2.slots[0].stylists.length < av.slots[0].stylists.length, 'availability must shrink after booking');

  const cancelled = await ok('/api/cancel', { method: 'POST', body: JSON.stringify({ public_id: first.booking.public_id, phone: '01000000001' }) });
  assert.equal(cancelled.booking.status, 'cancelled');
  const wrongPhone = await call('/api/cancel', { method: 'POST', body: JSON.stringify({ public_id: other.booking.public_id, phone: '01000000009' }) });
  assert.equal(wrongPhone.status, 403, 'cancel with the wrong phone must be refused');

  const agenda = await ok('/api/agenda?date=' + day);
  assert.ok(agenda.bookings.some(b => b.public_id === other.booking.public_id), 'agenda should list the booking');
  const stats = await ok('/api/stats');
  assert.ok(stats.date, 'stats should return a date');
  const closed = await ok('/api/availability?date=' + '2026-12-04' + '&service_id=' + service.id);
  assert.equal(closed.slots.length, 0, 'Friday must have no slots');
  console.log('OK', base, '| services', cfg.services.length, '| slots', av.slots.length, '| bookings created', 2, '| today booked', stats.today.booked, '| utilization', stats.utilization + '%');
})().catch(e => { console.error('VERIFY FAILED:', e.message); process.exit(1); });

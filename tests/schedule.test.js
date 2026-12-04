const test = require('node:test');
const assert = require('node:assert');
const S = require('../lib/schedule');

const STYLISTS = [1, 2, 3];

test('Friday is closed, Saturday is open', () => {
  assert.equal(S.isOpenDay('2026-12-04'), false);
  assert.equal(S.isOpenDay('2026-12-05'), true);
  assert.equal(S.freeSlots({ dateStr: '2026-12-04', durationMin: 45, bookings: [], stylistIds: STYLISTS }).length, 0);
});

test('slots run from 10:00 and stop early enough for the service plus buffer', () => {
  const slots = S.freeSlots({ dateStr: '2026-12-05', durationMin: 45, bookings: [], stylistIds: STYLISTS });
  assert.equal(slots[0].time, '10:00');
  const last = slots[slots.length - 1];
  assert.ok(last.minute + 45 + S.BUFFER_MIN <= S.CLOSE_MIN);
  assert.ok(!slots.some(s => s.time === '19:30'));
});

test('a booked slot blocks the service plus the cleaning buffer', () => {
  const bookings = [{ stylist_id: 1, start_min: 600, end_min: 645, status: 'booked' }];
  assert.equal(S.stylistFree(1, 600, 45, bookings), false);
  assert.equal(S.stylistFree(1, 645, 45, bookings), false);
  assert.equal(S.stylistFree(1, 660, 45, bookings), true);
  assert.equal(S.stylistFree(2, 600, 45, bookings), true);
});

test('cancelled bookings do not block anything', () => {
  const bookings = [{ stylist_id: 1, start_min: 600, end_min: 645, status: 'cancelled' }];
  assert.equal(S.stylistFree(1, 600, 45, bookings), true);
});

test('free slots list every stylist still available', () => {
  const bookings = [{ stylist_id: 1, start_min: 600, end_min: 645, status: 'booked' }];
  const slots = S.freeSlots({ dateStr: '2026-12-05', durationMin: 45, bookings, stylistIds: STYLISTS });
  const ten = slots.find(s => s.minute === 600);
  assert.deepEqual(ten.stylists, [2, 3]);
});

test('a 3 hour service only fits in the morning', () => {
  const slots = S.freeSlots({ dateStr: '2026-12-05', durationMin: 180, bookings: [], stylistIds: STYLISTS });
  assert.ok(slots.length > 0);
  assert.ok(slots.every(s => s.minute + 180 + S.BUFFER_MIN <= S.CLOSE_MIN));
  assert.ok(slots[slots.length - 1].minute <= 16 * 60 + 45);
});

test('pickStylist returns the first free stylist or null', () => {
  const bookings = [{ stylist_id: 1, start_min: 600, end_min: 645, status: 'booked' }];
  assert.equal(S.pickStylist(STYLISTS, 600, 45, bookings), 2);
  assert.equal(S.pickStylist([1], 600, 45, bookings), null);
});

test('cancellation is free until two hours before the start', () => {
  const start = Date.parse('2026-12-05T14:00:00+02:00');
  assert.equal(S.canCancel(start, start - 3 * 3600 * 1000), true);
  assert.equal(S.canCancel(start, start - 2 * 3600 * 1000), true);
  assert.equal(S.canCancel(start, start - 1 * 3600 * 1000), false);
});

test('utilization is booked minutes over open minutes times stylists', () => {
  const bookings = [{ start_min: 600, end_min: 660, status: 'booked' }, { start_min: 660, end_min: 720, status: 'cancelled' }];
  assert.equal(S.utilization(bookings, [1, 2], '2026-12-05'), 5);
});

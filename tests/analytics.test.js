'use strict';
const test = require('node:test');
const assert = require('node:assert');
const S = require('../lib/schedule');
const A = require('../lib/analytics');

const DATE = '2026-12-08'; // a Tuesday
const bookings = [
  { stylist_id: 1, start_min: 600, end_min: 660, status: 'booked' },
  { stylist_id: 1, start_min: 700, end_min: 730, status: 'done' },
  { stylist_id: 2, start_min: 600, end_min: 720, status: 'booked' },
  { stylist_id: 2, start_min: 800, end_min: 860, status: 'cancelled' },
];

test('one pass agrees with the per-stylist utilisation it replaces', () => {
  const u = A.groupUtilization(bookings, [1, 2], DATE);
  assert.equal(u.byStylist[1], S.utilization(bookings.filter((b) => b.stylist_id === 1), [1], DATE));
  assert.equal(u.byStylist[2], S.utilization(bookings.filter((b) => b.stylist_id === 2), [2], DATE));
  assert.equal(u.total, S.utilization(bookings, [1, 2], DATE));
});

test('cancelled bookings take no time out of the day', () => {
  const u = A.groupUtilization(bookings, [1, 2], DATE);
  assert.equal(u.bookedMinutes, 210);
  assert.equal(u.bookings, 3);
});

test('an empty day is zero, not NaN', () => {
  const u = A.groupUtilization([], [1, 2, 3], DATE);
  assert.equal(u.total, 0);
  assert.equal(u.bookedMinutes, 0);
  assert.deepEqual(u.byStylist, { 1: 0, 2: 0, 3: 0 });
});

test('the closed day reads zero even with bookings on it', () => {
  const friday = '2026-12-11';
  assert.equal(S.isOpenDay(friday), false);
  assert.equal(A.groupUtilization(bookings, [1, 2], friday).total, 0);
});

test('a booking on a stylist who is not on the list still counts in the day total', () => {
  const rows = bookings.concat([{ stylist_id: 9, start_min: 600, end_min: 630, status: 'booked' }]);
  const u = A.groupUtilization(rows, [1, 2], DATE);
  assert.equal(u.bookedMinutes, 240);
  assert.deepEqual(Object.keys(u.byStylist), ['1', '2']);
});

test('broken rows are skipped instead of poisoning the numbers', () => {
  const rows = [{ stylist_id: 1, start_min: 660, end_min: 600, status: 'booked' }, { stylist_id: 1, start_min: 'x', end_min: 'y' }];
  const u = A.groupUtilization(rows, [1], DATE);
  assert.equal(u.bookedMinutes, 0);
  assert.equal(u.bookings, 0);
});

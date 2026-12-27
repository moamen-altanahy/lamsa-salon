import * as S from '../src/lib/schedule';
import * as A from '../src/lib/analytics';

const DATE = '2026-12-08'; // a Tuesday
const bookings = [
  { stylist_id: 1, start_min: 600, end_min: 660, status: 'booked' },
  { stylist_id: 1, start_min: 700, end_min: 730, status: 'done' },
  { stylist_id: 2, start_min: 600, end_min: 720, status: 'booked' },
  { stylist_id: 2, start_min: 800, end_min: 860, status: 'cancelled' },
];

test('one pass agrees with the per-stylist utilisation it replaces', () => {
  const u = A.groupUtilization(bookings, [1, 2], DATE as any);
  expect(u.byStylist[1]).toBe(S.utilization(bookings.filter((b) => b.stylist_id === 1), [1], DATE) as any);
  expect(u.byStylist[2]).toBe(S.utilization(bookings.filter((b) => b.stylist_id === 2), [2], DATE) as any);
  expect(u.total).toBe(S.utilization(bookings, [1, 2], DATE) as any);
});

test('cancelled bookings take no time out of the day', () => {
  const u = A.groupUtilization(bookings, [1, 2], DATE as any);
  expect(u.bookedMinutes).toBe(210);
  expect(u.bookings).toBe(3);
});

test('an empty day is zero, not NaN', () => {
  const u = A.groupUtilization([], [1, 2, 3], DATE as any);
  expect(u.total).toBe(0);
  expect(u.bookedMinutes).toBe(0);
  expect(u.byStylist).toEqual({ 1: 0, 2: 0, 3: 0 });
});

test('the closed day reads zero even with bookings on it', () => {
  const friday = '2026-12-11';
  expect(S.isOpenDay(friday)).toBe(false);
  expect(A.groupUtilization(bookings, [1, 2], friday).total).toBe(0 as any);
});

test('a booking on a stylist who is not on the list still counts in the day total', () => {
  const rows = bookings.concat([{ stylist_id: 9, start_min: 600, end_min: 630, status: 'booked' }]);
  const u = A.groupUtilization(rows, [1, 2], DATE as any);
  expect(u.bookedMinutes).toBe(240);
  expect(Object.keys(u.byStylist)).toEqual(['1', '2']);
});

test('broken rows are skipped instead of poisoning the numbers', () => {
  const rows = [{ stylist_id: 1, start_min: 660, end_min: 600, status: 'booked' }, { stylist_id: 1, start_min: 'x', end_min: 'y' }];
  const u = A.groupUtilization(rows as any, [1], DATE);
  expect(u.bookedMinutes).toBe(0);
  expect(u.bookings).toBe(0);
});

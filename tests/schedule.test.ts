import * as S from '../src/lib/schedule';

const STYLISTS = [1, 2, 3];

test('Friday is closed, Saturday is open', () => {
  expect(S.isOpenDay('2026-12-04')).toBe(false);
  expect(S.isOpenDay('2026-12-05')).toBe(true);
  expect(S.freeSlots({ dateStr: '2026-12-04', durationMin: 45, bookings: [], stylistIds: STYLISTS } as any).length).toBe(0);
});

test('slots run from 10:00 and stop early enough for the service plus buffer', () => {
  const slots = S.freeSlots({ dateStr: '2026-12-05', durationMin: 45, bookings: [], stylistIds: STYLISTS } as any);
  expect(slots[0].time).toBe('10:00');
  const last = slots[slots.length - 1];
  expect(last.minute + 45 + S.BUFFER_MIN <= S.CLOSE_MIN).toBeTruthy();
  expect(!slots.some(s => s.time === '19:30')).toBeTruthy();
});

test('a booked slot blocks the service plus the cleaning buffer', () => {
  const bookings = [{ stylist_id: 1, start_min: 600, end_min: 645, status: 'booked' }];
  expect(S.stylistFree(1, 600, 45, bookings)).toBe(false);
  expect(S.stylistFree(1, 645, 45, bookings)).toBe(false);
  expect(S.stylistFree(1, 660, 45, bookings)).toBe(true);
  expect(S.stylistFree(2, 600, 45, bookings)).toBe(true);
});

test('cancelled bookings do not block anything', () => {
  const bookings = [{ stylist_id: 1, start_min: 600, end_min: 645, status: 'cancelled' }];
  expect(S.stylistFree(1, 600, 45, bookings)).toBe(true);
});

test('free slots list every stylist still available', () => {
  const bookings = [{ stylist_id: 1, start_min: 600, end_min: 645, status: 'booked' }];
  const slots = S.freeSlots({ dateStr: '2026-12-05', durationMin: 45, bookings, stylistIds: STYLISTS } as any);
  const ten = slots.find(s => s.minute === 600);
  expect(ten.stylists).toEqual([2, 3]);
});

test('a 3 hour service only fits in the morning', () => {
  const slots = S.freeSlots({ dateStr: '2026-12-05', durationMin: 180, bookings: [], stylistIds: STYLISTS } as any);
  expect(slots.length > 0).toBeTruthy();
  expect(slots.every(s => s.minute + 180 + S.BUFFER_MIN <= S.CLOSE_MIN)).toBeTruthy();
  expect(slots[slots.length - 1].minute <= 16 * 60 + 45).toBeTruthy();
});

test('pickStylist returns the first free stylist or null', () => {
  const bookings = [{ stylist_id: 1, start_min: 600, end_min: 645, status: 'booked' }];
  expect(S.pickStylist(STYLISTS, 600, 45, bookings)).toBe(2);
  expect(S.pickStylist([1], 600, 45, bookings)).toBe(null);
});

test('cancellation is free until two hours before the start', () => {
  const start = Date.parse('2026-12-05T14:00:00+02:00');
  expect(S.canCancel(start, start - 3 * 3600 * 1000)).toBe(true);
  expect(S.canCancel(start, start - 2 * 3600 * 1000)).toBe(true);
  expect(S.canCancel(start, start - 1 * 3600 * 1000)).toBe(false);
});

test('utilization is booked minutes over open minutes times stylists', () => {
  const bookings = [{ start_min: 600, end_min: 660, status: 'booked' }, { start_min: 660, end_min: 720, status: 'cancelled' }];
  expect(S.utilization(bookings, [1, 2], '2026-12-05')).toBe(5 as any);
});

// Booking rules for Lamsa. Pure functions, no database, fully unit tested.
export const OPEN_MIN = 10 * 60; // 10:00
export const CLOSE_MIN = 20 * 60; // 20:00
export const GRID_MIN = 15; // مواعيد كل 15 دقيقة
export const BUFFER_MIN = 15; // وقت تنظيف بعد كل خدمة
export const CANCEL_HOURS = 2; // إلغاء مجاني حتى ساعتين قبل الميعاد

export type StylistId = string | number;

export interface Booking {
  /** optional: a summary that only needs the span does not have to carry it */
  stylist_id?: StylistId;
  start_min: number;
  end_min: number;
  status: string;
}

export interface FreeSlot {
  minute: number;
  time: string;
  stylists: StylistId[];
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

export function fmt(min: number): string {
  return pad(Math.floor(min / 60)) + ':' + pad(min % 60);
}

export function parseTime(hhmm: string): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm).trim());
  if (!m) throw new Error('وقت غير صحيح');
  const v = Number(m[1]) * 60 + Number(m[2]);
  if (v < 0 || v >= 24 * 60) throw new Error('وقت غير صحيح');
  return v;
}

export function dayOfWeek(dateStr: string): number {
  const d = new Date(dateStr + 'T12:00:00Z');
  if (Number.isNaN(d.getTime())) throw new Error('تاريخ غير صحيح');
  return d.getUTCDay(); // 0 = الأحد ... 5 = الجمعة
}

export function isOpenDay(dateStr: string): boolean {
  return dayOfWeek(dateStr) !== 5;
}

export function fitsInDay(startMin: number, durationMin: number): boolean {
  return startMin >= OPEN_MIN && startMin + durationMin + BUFFER_MIN <= CLOSE_MIN;
}

export function overlaps(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  return aStart < bEnd && bStart < aEnd;
}

// كل فترة محجوزة بتحجز الموعد + وقت التنظيف اللي بعدها
function blocked(booking: Booking): { start: number; end: number } {
  return { start: booking.start_min, end: booking.end_min + BUFFER_MIN };
}

export function stylistFree(
  stylistId: StylistId,
  startMin: number,
  durationMin: number,
  bookings: Booking[],
): boolean {
  const end = startMin + durationMin;
  return !bookings
    .filter((b) => b.stylist_id === stylistId && b.status !== 'cancelled')
    .some((b) => {
      const bl = blocked(b);
      return overlaps(startMin, end, bl.start, bl.end);
    });
}

export function freeSlots(input: {
  dateStr: string;
  durationMin: number;
  bookings: Booking[];
  stylistIds: StylistId[];
}): FreeSlot[] {
  const { dateStr, durationMin, bookings, stylistIds } = input;
  if (!isOpenDay(dateStr)) return [];
  const out: FreeSlot[] = [];
  for (let t = OPEN_MIN; fitsInDay(t, durationMin); t += GRID_MIN) {
    const free = stylistIds.filter((id) => stylistFree(id, t, durationMin, bookings));
    if (free.length) out.push({ minute: t, time: fmt(t), stylists: free });
  }
  return out;
}

export function pickStylist(
  stylistIds: StylistId[],
  startMin: number,
  durationMin: number,
  bookings: Booking[],
): StylistId | null {
  return stylistIds.find((id) => stylistFree(id, startMin, durationMin, bookings)) || null;
}

export function canCancel(startAtMs: number, nowMs: number): boolean {
  return startAtMs - nowMs >= CANCEL_HOURS * 3600 * 1000;
}

export function utilization(bookings: Booking[], stylistIds: StylistId[], dateStr: string): number {
  if (!isOpenDay(dateStr)) return 0;
  const openMin = CLOSE_MIN - OPEN_MIN;
  const booked = bookings
    .filter((b) => b.status !== 'cancelled')
    .reduce((s, b) => s + (b.end_min - b.start_min), 0);
  const capacity = openMin * stylistIds.length;
  return capacity ? Math.round((booked / capacity) * 1000) / 10 : 0;
}

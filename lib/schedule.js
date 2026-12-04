// Booking rules for Lamsa. Pure functions, no database, fully unit tested.
const OPEN_MIN = 10 * 60;      // 10:00
const CLOSE_MIN = 20 * 60;     // 20:00
const GRID_MIN = 15;           // مواعيد كل 15 دقيقة
const BUFFER_MIN = 15;         // وقت تنظيف بعد كل خدمة
const CANCEL_HOURS = 2;        // إلغاء مجاني حتى ساعتين قبل الميعاد

function pad(n) { return String(n).padStart(2, '0'); }
function fmt(min) { return pad(Math.floor(min / 60)) + ':' + pad(min % 60); }
function parseTime(hhmm) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm).trim());
  if (!m) throw new Error('وقت غير صحيح');
  const v = Number(m[1]) * 60 + Number(m[2]);
  if (v < 0 || v >= 24 * 60) throw new Error('وقت غير صحيح');
  return v;
}
function dayOfWeek(dateStr) {
  const d = new Date(dateStr + 'T12:00:00Z');
  if (Number.isNaN(d.getTime())) throw new Error('تاريخ غير صحيح');
  return d.getUTCDay(); // 0 = الأحد ... 5 = الجمعة
}
function isOpenDay(dateStr) { return dayOfWeek(dateStr) !== 5; }

function fitsInDay(startMin, durationMin) {
  return startMin >= OPEN_MIN && startMin + durationMin + BUFFER_MIN <= CLOSE_MIN;
}

function overlaps(aStart, aEnd, bStart, bEnd) { return aStart < bEnd && bStart < aEnd; }

// كل فترة محجوزة بتحجز الموعد + وقت التنظيف اللي بعدها
function blocked(booking) { return { start: booking.start_min, end: booking.end_min + BUFFER_MIN }; }

function stylistFree(stylistId, startMin, durationMin, bookings) {
  const end = startMin + durationMin;
  return !bookings
    .filter(b => b.stylist_id === stylistId && b.status !== 'cancelled')
    .some(b => { const bl = blocked(b); return overlaps(startMin, end, bl.start, bl.end); });
}

function freeSlots({ dateStr, durationMin, bookings, stylistIds }) {
  if (!isOpenDay(dateStr)) return [];
  const out = [];
  for (let t = OPEN_MIN; fitsInDay(t, durationMin); t += GRID_MIN) {
    const free = stylistIds.filter(id => stylistFree(id, t, durationMin, bookings));
    if (free.length) out.push({ minute: t, time: fmt(t), stylists: free });
  }
  return out;
}

function pickStylist(stylistIds, startMin, durationMin, bookings) {
  return stylistIds.find(id => stylistFree(id, startMin, durationMin, bookings)) || null;
}

function canCancel(startAtMs, nowMs) {
  return startAtMs - nowMs >= CANCEL_HOURS * 3600 * 1000;
}

function utilization(bookings, stylistIds, dateStr) {
  if (!isOpenDay(dateStr)) return 0;
  const openMin = CLOSE_MIN - OPEN_MIN;
  const booked = bookings.filter(b => b.status !== 'cancelled').reduce((s, b) => s + (b.end_min - b.start_min), 0);
  const capacity = openMin * stylistIds.length;
  return capacity ? Math.round((booked / capacity) * 1000) / 10 : 0;
}

module.exports = { OPEN_MIN, CLOSE_MIN, GRID_MIN, BUFFER_MIN, CANCEL_HOURS, fmt, parseTime, isOpenDay, dayOfWeek, fitsInDay, overlaps, stylistFree, freeSlots, pickStylist, canCancel, utilization };

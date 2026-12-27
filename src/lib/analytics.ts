// Day summaries computed in one pass over the bookings instead of one filtered
// copy per stylist, so a busy day with thousands of rows stays cheap.
import * as S from './schedule';

export interface GroupUtilization {
  byStylist: Record<string, number>;
  total: number;
  bookedMinutes: number;
  bookings: number;
}

function pct(minutes: number, stylistCount: number, open: boolean): number {
  if (!open || !stylistCount) return 0;
  const capacity = (S.CLOSE_MIN - S.OPEN_MIN) * stylistCount;
  return capacity ? Math.round((minutes / capacity) * 1000) / 10 : 0;
}

export function groupUtilization(
  bookings: S.Booking[],
  stylistIds: S.StylistId[],
  dateStr: string,
): GroupUtilization {
  const ids = (stylistIds || []).slice();
  const minutes = new Map<S.StylistId, number>(ids.map((id) => [id, 0]));
  let totalMinutes = 0;
  let counted = 0;
  for (const b of bookings || []) {
    if (!b || b.status === 'cancelled') continue;
    const span = Number(b.end_min) - Number(b.start_min);
    if (!Number.isFinite(span) || span <= 0) continue;
    counted += 1;
    totalMinutes += span;
    if (b.stylist_id !== undefined && minutes.has(b.stylist_id))
      minutes.set(b.stylist_id, (minutes.get(b.stylist_id) as number) + span);
  }
  const open = S.isOpenDay(dateStr);
  const byStylist: Record<string, number> = {};
  for (const id of ids) byStylist[id] = pct(minutes.get(id) as number, 1, open);
  return {
    byStylist,
    total: pct(totalMinutes, ids.length, open),
    bookedMinutes: totalMinutes,
    bookings: counted,
  };
}

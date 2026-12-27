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
Object.defineProperty(exports, "__esModule", { value: true });
exports.groupUtilization = groupUtilization;
// Day summaries computed in one pass over the bookings instead of one filtered
// copy per stylist, so a busy day with thousands of rows stays cheap.
const S = __importStar(require("./schedule"));
function pct(minutes, stylistCount, open) {
    if (!open || !stylistCount)
        return 0;
    const capacity = (S.CLOSE_MIN - S.OPEN_MIN) * stylistCount;
    return capacity ? Math.round((minutes / capacity) * 1000) / 10 : 0;
}
function groupUtilization(bookings, stylistIds, dateStr) {
    const ids = (stylistIds || []).slice();
    const minutes = new Map(ids.map((id) => [id, 0]));
    let totalMinutes = 0;
    let counted = 0;
    for (const b of bookings || []) {
        if (!b || b.status === 'cancelled')
            continue;
        const span = Number(b.end_min) - Number(b.start_min);
        if (!Number.isFinite(span) || span <= 0)
            continue;
        counted += 1;
        totalMinutes += span;
        if (minutes.has(b.stylist_id))
            minutes.set(b.stylist_id, minutes.get(b.stylist_id) + span);
    }
    const open = S.isOpenDay(dateStr);
    const byStylist = {};
    for (const id of ids)
        byStylist[id] = pct(minutes.get(id), 1, open);
    return {
        byStylist,
        total: pct(totalMinutes, ids.length, open),
        bookedMinutes: totalMinutes,
        bookings: counted,
    };
}

# لمسة — نظام حجز مواعيد كوافير (Lamsa Salon Booking)

[![CI](https://github.com/moamen-altanahy/lamsa-salon/actions/workflows/ci.yml/badge.svg)](https://github.com/moamen-altanahy/lamsa-salon/actions/workflows/ci.yml)
[![Jest](https://img.shields.io/badge/tests-Jest-2ea44f)](https://github.com/moamen-altanahy/lamsa-salon/actions/workflows/ci.yml)
[![TypeScript](https://img.shields.io/badge/source-TypeScript-3178c6)](https://github.com/moamen-altanahy/lamsa-salon/tree/main/src)

نظام حجز كامل لكوافير: الخدمات والأسعار، مواعيد متاحة محسوبة على السيرفر، حجز بدون تعارض، إلغاء بسياسة واضحة، أجندة يومية للكوافيرات، وتقارير إشغال وإيراد.

**Live:** https://moamen-altanahy.github.io/lamsa-salon/
**API:** https://lamsa-salon-delta.vercel.app

## What is real here

- **The availability is computed, not faked.** `lib/schedule.js` builds the slot grid from the salon's opening hours (10:00–20:00, closed Friday), the duration of each service, a 15-minute cleaning buffer after every appointment, and the bookings already stored in PostgreSQL. Covered by `tests/schedule.test.js` (9 tests).
- **Double booking is impossible.** A booking runs in a transaction that locks the stylist rows, re-checks the overlap, and inserts; a second request for the same stylist and slot gets HTTP 409 with a message. The end-to-end script proves it against the live API.
- **Bookings are rows in PostgreSQL** (`bookings`) with a sequence id (`LM-YYMMDD-0001`), a real status machine (`booked → done | cancelled | no_show`), and the cancellation rule enforced on the server (free until 2 hours before the start, phone must match).
- **Reports are SQL aggregates**: today's active bookings, expected revenue, cancellations, no-shows, utilisation per stylist (booked minutes ÷ open minutes), next 7 days, top services over 30 days.
- Service list and prices are the salon's own price list; the salon is a fictional brand, the schedule rules and the booking data are real.

## Stack

Node.js 22 serverless functions on Vercel + PostgreSQL (Neon) + vanilla HTML/CSS/JS front end on GitHub Pages.

## Run locally

```bash
npm install
export DATABASE_URL="postgresql://.../lamsa?sslmode=require"
npm run db:init && npm run db:seed
npm run dev                 # http://localhost:3000
npm test                    # schedule + booking rules
node scripts/verify-live.js http://localhost:3000
```

## API

| Method | Path | What it does |
| --- | --- | --- |
| GET | `/api/services` | Services, stylists, opening rules |
| GET | `/api/availability?date=&service_id=` | Free slots for a day, with which stylists are free |
| POST | `/api/bookings` | Books a slot (409 if it is taken) |
| GET | `/api/bookings?phone=` | A customer's bookings, with a cancellable flag |
| POST | `/api/cancel` | Cancels if allowed by the policy and the phone matches |
| POST | `/api/mark` | Staff marks a booking `done` or `no_show` |
| GET | `/api/agenda?date=` | The day's schedule per stylist |
| GET | `/api/stats` | Today's numbers, utilisation, 7-day revenue, top services |

## Screens

Services with prices and durations · booking flow (service → day → free slot → confirm) · my bookings with cancel · staff agenda with done/no-show · reports.

## Notes

- Times are handled in the salon's wall clock (Africa/Cairo): a booking stores a date plus minutes from midnight, so daylight saving never shifts an appointment.
- `scripts/verify-live.js` is the end-to-end check used after every deploy: it books, tries to double-book the same stylist, books with "any stylist", lists, cancels, and reads the agenda and reports.

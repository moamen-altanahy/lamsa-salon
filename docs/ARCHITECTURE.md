# Architecture — Lamsa salon booking

**What it is.** A booking system for a salon: services and prices, availability computed on the server, bookings that cannot
collide, cancellation with a stated policy, a daily agenda per stylist, and reports for utilisation and revenue. The
availability is real: `lib/schedule.js` builds the slot grid from the salon's opening hours (10:00-20:00, closed Friday),
each service's duration, a 15-minute cleaning buffer after every appointment, and the bookings already in Postgres.

**Live.** https://moamen-altanahy.github.io/lamsa-salon/ · **API.** https://lamsa-salon-delta.vercel.app ·
**Code.** https://github.com/moamen-altanahy/lamsa-salon

## Components

| Layer | Technology | Why |
| --- | --- | --- |
| Scheduling rules | `lib/schedule.js`, pure functions | the slot grid is the part that must be right, and it is testable without a server |
| API | Node 22 serverless functions (`api/`) plus `server.js` for local runs | one deploy unit per route, a plain server for the tests |
| Data | PostgreSQL (Neon) | the double-booking guarantee needs a transaction and a row lock |
| Frontend | `index.html`, `ui.js`, `styles.css` on GitHub Pages | a static page over the JSON API |
| Hardening | request id, security headers, budgets, JSON logs, error sink, status page | once, for every route |

## Booking rules

```
opening hours   10:00-20:00, closed Friday
slot length     service duration + 15 minutes cleaning buffer
availability    the grid minus the bookings already stored for that stylist
booking         runs in a transaction: lock the stylist rows, re-check the overlap, insert
                a second request for the same stylist and slot gets 409
booking id      LM-YYMMDD-0001, from a sequence
status          booked -> done | cancelled | no_show
cancellation    free until 2 hours before the start, and the phone number must match
```

## Data model

| Table | Carries |
| --- | --- |
| `services` | name, duration, price |
| `stylists` | name, working sections |
| `bookings` | booking id, service, stylist, start, end, phone, status |
| `audit_log` | writes, with the request id |
| `error_events` | browser and server errors |

Invariants: no two bookings overlap for one stylist; a slot grid never offers a time the rules exclude; a cancellation
outside the free window is refused with the reason; reports are SQL aggregates over bookings, not stored totals.

## Routes

- `GET /api/services`, `GET /api/availability?date=&service_id=`, `POST /api/bookings`, `POST /api/bookings/:id/cancel`
- `GET /api/agenda?date=`, `GET /api/reports`
- `GET /health`, `GET /status`, `POST /api/errors`, `GET /api/errors/summary`

## Where the numbers on the status page come from

CI runs the scheduling tests and the API tests with coverage, starts the app, runs the end-to-end script (which proves the
409 against the live API) and the load test (200 requests), then writes `status.json`, which `/status` renders. The
committed run records 53 tests passed, 0 failed, coverage of 63.42% statements (69.58% branches) and a p95 of 30.3 ms over
200 requests with 0 errors.

## Known limits

- Coverage is 63.4% on statements: the front-end script and some report branches are not covered by the suite.
- No restore drill recorded for the database.
- The salon is a fictional brand; the price list is its own and the schedule rules are real.
- No staging deployment with its own database.

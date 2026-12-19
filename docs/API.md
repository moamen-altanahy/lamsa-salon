# API reference — Lamsa Salon

Base URL: https://lamsa-salon-delta.vercel.app. Every answer is JSON with `Cache-Control: no-store`, except the read endpoints
listed as cached. Every answer carries an `X-Request-Id` header, and every error carries the same id
in the body as `request_id`, so a report can be traced to one request.

Errors: `400` for a bad request (the body says which field), `401` for a missing or wrong key,
`404` for an unknown route or record, `429` with `Retry-After` when a limit is hit, `503` when the
database does not answer.

## Pages

| Path | What it is |
|---|---|
| `/` | the app |
| `/status` | the status page: one row per item of the standard, with its evidence |
| `/demo` | the guided demo: every button sends a real request and prints the real answer |

## Endpoints

| Method | Path | What it returns | Notes |
|---|---|---|---|
| GET | `/api/health` | liveness and readiness: one check per dependency, `503` if one fails | no cache |
| GET | `/api/ops/status` | the CI numbers from `status.json` and the live check | no cache |
| GET | `/api/audit` | the newest audit rows: who, what, record, when, IP, request id | `X-Admin-Key`; `401` without it |
| GET | `/api/services` | services, stylists and opening hours | cached 60 s |
| GET | `/api/availability` | free slots for a date and a service | cached 60 s |
| GET | `/api/agenda` | the day agenda | needs the staff key |
| GET | `/api/bookings` | a visitor's bookings by phone |  |
| POST | `/api/bookings` | book a slot | rate limited; the audit log records it |
| POST | `/api/cancel` | cancel a booking | rate limited |
| POST | `/api/mark` | move a booking through its states | staff key |

## Authentication

`X-Admin-Key` reads the audit log; the agenda, the reports and the state changes need the staff key.

## Limits

Writes are limited per client with `429` and `Retry-After`; the booking rules live in the database.

## Data source

Every number comes from Postgres through SQL. Availability is computed from bookings in the database, not from a fixture.

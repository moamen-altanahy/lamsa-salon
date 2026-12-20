# Runbook — Lamsa salon booking

## 1. Check the service

```bash
curl -s https://lamsa-salon-delta.vercel.app/health | jq .
curl -s "https://lamsa-salon-delta.vercel.app/api/availability?date=$(date +%F)&service_id=1" | jq '.slots | length'
```

`/health` checks the database. Availability for today is the fastest proof that the rules and the data are both alive.

## 2. Run it locally

```bash
npm ci
export DATABASE_URL="postgresql://user:pass@host/db"
node scripts/init-db.js && node scripts/seed.js
node server.js            # http://127.0.0.1:3000
```

## 3. Environment

| Variable | Meaning |
| --- | --- |
| `DATABASE_URL` | Postgres connection string, required |
| `RATE_LIMIT` | request budget per client |
| `APP_VERSION` | reported on `/health` |

## 4. Tests, the way CI runs them

```bash
npm test                       # schedule and API tests with coverage
node tests/api.e2e.mjs         # end-to-end, including the 409 on a double booking
node scripts/load-test.mjs     # 200 requests
node scripts/status-report.mjs # writes status.json
```

## 5. Deploy

Push to `main`: Vercel deploys the API, and the static page publishes to GitHub Pages from the same branch.

## 6. Rollback

Revert the commit and push. Bookings live in Postgres; a code rollback does not move them, so a bad booking made by the
previous version stays and has to be cancelled through the API.

## 7. Backup and restore

```bash
pg_dump "$DATABASE_URL" -Fc > lamsa-$(date +%F).dump
pg_restore -d "$DATABASE_URL" --clean --if-exists lamsa-$(date +%F).dump
```

No drill result is recorded in `status.json` for this project; the export is the only backup that exists.

## 8. When something looks wrong

1. `GET /health` — the database check.
2. `GET /api/availability?date=&service_id=` — an empty list can mean the day is closed (Friday) or fully booked.
3. `GET /api/agenda?date=` — what is actually booked for that day.
4. Take the request id from the response headers and grep the logs.

| Symptom | Likely cause | What to do |
| --- | --- | --- |
| No slots on a date | the salon is closed (Friday) or the day is full | check the agenda for that date |
| Booking returns 409 | the slot was taken between the read and the write | offer the next slot; the lock did its job |
| Cancel refused | less than 2 hours before the start, or the phone does not match | staff cancellation, or explain the policy |
| Utilisation looks low | booked minutes over open minutes, and open minutes exclude Friday | check the report's denominator |

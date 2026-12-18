# Runbook

## Check the service

```bash
curl -s https://lamsa-salon-delta.vercel.app/api/health | jq .          # 200 and checks.db.ok true
curl -s https://lamsa-salon-delta.vercel.app/api/ops/status | jq .live   # what the status page reads
curl -s https://lamsa-salon-delta.vercel.app/status.html | head -5       # the page a stranger opens
```

## Run it locally

```bash
npm ci
export DATABASE_URL=postgres://user:pass@host:5432/db
npm run db:init && npm run db:seed
npm test                 # unit tests
npm run dev              # http://localhost:3114
npm run e2e              # end-to-end suite against a running instance
```

## Run the tests the way CI does

```bash
npm run test:coverage
LOAD_URL=http://127.0.0.1:3114/api/services npm run load
DRILL_TABLES="stylists,services,bookings" npm run drill
npm run status -- --coverage coverage/coverage-summary.json --node-test-log test.log \
  --load load-results.json --e2e-log e2e.log --whats-new docs/whats-new.json --out status.json
```

## Deploy

- `main` deploys production, `staging` deploys the staging URL, both after the tests pass.
- After a deploy: check `/api/health` and `/status.html` on the new URL before saying it is live.

## Backup and restore

```bash
pg_dump "$DATABASE_URL" -Fc -f backup-$(date +%F).dump
DRILL_TABLES="stylists,services,bookings" node scripts/backup-restore-drill.mjs   # restore into scratch, compare counts
pg_restore --clean --no-owner -d "$DATABASE_URL" backup-YYYY-MM-DD.dump
```

## When something is wrong

| Symptom | First check | Then |
| --- | --- | --- |
| `/api/health` 503 | the `checks` object | is `DATABASE_URL` set? is the database awake? |
| status page shows old numbers | the last run on `main` | did the `[skip ci]` status commit land? |
| 429 on normal use | `THROTTLE_LIMIT` | raise it, or narrow the route's own limit |
| slow responses | the load test p95 and the access log's `ms` | missing index, or a cold start |

## Access and secrets

`DATABASE_URL` lives in the host's environment variables and in the CI service container only.
The staff key (`LAMSA_ADMIN_KEY`) lives in the host environment; unset means the staff screens are open for the public demo.

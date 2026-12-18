# Architecture

**What it is.** Lamsa Salon (كوافير لمسة) is a small business application with a serverless API
and a Postgres database behind it. A visitor opens the page, the page calls the API, the API reads and
writes the database.

**Live.** https://lamsa-salon-delta.vercel.app · **Staging.** set by the staging branch deploy · **Health.** `https://lamsa-salon-delta.vercel.app/api/health` ·
**Status.** `https://lamsa-salon-delta.vercel.app/status.html` · **API docs.** the route list in this file and `README.md`

## Components

| Layer | Technology | Why |
| --- | --- | --- |
| API | Node 22 serverless functions (`api/index.js` and one thin file per route) | one handler, no framework to keep patched |
| Database | PostgreSQL (hosted, connection string in `DATABASE_URL`) | real rows, real constraints, real transactions |
| Frontend | plain HTML/CSS/JS in the repository root | loads fast, no build step to break |
| Hosting | Vercel for the API, GitHub Pages for the static copy of the page | free tier, both deploy from the same repository |
| CI | GitHub Actions with a `postgres:16` service | the suite runs against a real database, not a mock |

## Request path

1. The browser loads the page (GitHub Pages, or the Vercel copy) and calls the API.
2. `api/index.js` gives the request an id, sets the security headers, applies the write rate limit,
   then routes by path.
3. Routes that move money-bearing records check the staff key before touching the database.
4. `lib/db.js` runs the query on one pooled connection; a cold database is retried instead of failing.
5. Every response carries `X-Request-ID` and `X-Response-Time-ms`, and one JSON log line is written
   with the same id, the status and the duration.

## Data model

Tables: stylists,services,bookings. The rules that must never break live in the database and in the tests:
quantities are integers, money is `numeric` (never a float), and a write that changes several rows
runs inside one transaction.

## Where the numbers on the status page come from

| Number | Source |
| --- | --- |
| test count | the `node --test` summary in `test.log`, parsed by `scripts/status-report.mjs` |
| coverage | `coverage/coverage-summary.json` from `c8` |
| last CI run | `GITHUB_RUN_ID`, `GITHUB_SHA` and the run URL written into `status.json` by that run |
| response time | the load test's p95 in `load-results.json`, plus the live round trip measured by the page |
| health | a live `select 1` against the database on every call |

## Known limits

- The rate limiter is in-process, so on a serverless host the effective limit is per warm instance,
  not global. The number is still real; the scope is smaller than a shared limiter.
- No managed backups on the free tier: the backup story is the restore drill in CI plus a scheduled
  export, and the drill output is the evidence.
- Serverless cold starts show up in the p95 of the first requests after idle.

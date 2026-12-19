# Technical decisions

## D-001 — The status numbers are a generated file, never typed by hand

**Chosen:** `scripts/status-report.mjs` reads the test, coverage, load and e2e output of the run and
writes `status.json`; the workflow commits it back with `[skip ci]`.
**Rejected:** numbers in the HTML.
**Why:** a number a person can type drifts from the truth, and then every other claim is worth less.
**Cost:** the workflow needs write permission to push that commit.

## D-002 — The health endpoint checks the database

**Chosen:** `/api/health` runs `select 1` on every call and answers 503 when it fails, with the
per-check timing in the body.
**Rejected:** a static `{"ok":true}`.
**Why:** a health check that cannot fail is decoration.
**Cost:** a health poll costs one database round trip.

## D-003 — Rate limits come from the environment

**Chosen:** `THROTTLE_LIMIT` and `THROTTLE_TTL_MS`; CI raises the limit for the suite.
**Rejected:** a constant in the code.
**Why:** the same code has to be strict in production and usable in a test run.
**Cost:** a misconfigured environment silently loosens the limit, so the runbook names the variables.

## D-004 — Backups are proven by a restore

**Chosen:** `scripts/backup-restore-drill.mjs` dumps the database, restores into a scratch database,
compares row counts table by table, drops the scratch database. It runs in CI on every push to main.
**Rejected:** claiming managed backups the free tier does not provide.
**Why:** a dump that was never restored is not a backup.
**Cost:** the drill needs a second database's worth of space in the CI database.

## D-005 — Staging is a second deployment with its own data

**Chosen:** the `staging` branch deploys the same code to its own URL against its own database.
**Rejected:** pointing a "staging" link at production.
**Why:** the portfolio contract asks for a URL a stranger can open and a health endpoint that answers
without a login, while the production data stays clean for the demo.

## D-006 — Error tracking is internal

**Chosen:** the browser posts uncaught errors to the API, the row keeps message, stack, url, user
agent and request id; the status page shows the count.
**Rejected:** a third-party error service with an account and a paid tier.
**Why:** same information at this scale, nothing leaves the deployment.

## Limits of the free tier

- In-process rate limiter: per warm instance, not global.
- No managed database backups: the restore drill plus a scheduled export is the backup story.
- Cold starts on the serverless host: the p95 includes them, and it is reported as measured.

## Two findings that do not apply here, and why

- **A host allowlist for the staging hostname.** Django and Flask validate the `Host` header; this
  service does not. It is FastAPI, which accepts any host and is protected by the platform's routing
  and the security headers this project sets, so there is no `ALLOWED_HOSTS` to extend. If a host
  check is ever added, the staging hostname has to be in it.
- **Setting the seed account's password on every run.** This project has no user accounts and no
  passwords, so there is no seed account that could silently become unusable.

## Deploy budget

The host allows one hundred deployments a day across the whole programme, and a deploy hook and
a git push spend the same allowance. That is why this repository deploys once per project per
day, from a push to `main` (production) or `staging` (staging), and only when the work is
batched. No deploy is spent to look at a setting or a route: a change is checked locally or it
shows up on the next real deploy.

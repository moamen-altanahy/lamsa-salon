# Case study: Lamsa Salon

**Live.** https://lamsa-salon-delta.vercel.app · **Status.** https://lamsa-salon-delta.vercel.app/status.html · **Code.** the repository this file is in

## The problem

A small business runs this part of its day on paper, a phone call and a spreadsheet. The spreadsheet
cannot refuse a bad value, two people editing it produce two truths, and nobody can tell what happened
last Tuesday without asking. The cost is not the software licence, it is the hour spent reconciling.

## What was built

Lamsa Salon puts that one workflow on a database the business controls: the records it manages
are the tables `stylists,services,bookings`, the API is the only writer, and the page is a thin client over it.
The invariant the code protects is stated in the tests and enforced in the database, not in a comment.

## How it is put together

Node 22 serverless functions over PostgreSQL, plain HTML/CSS/JS in front, GitHub Actions running the
suite against a real `postgres:16` service, Vercel and GitHub Pages for hosting. The detail is in
`docs/ARCHITECTURE.md`.

## The hard parts, and what was done about them

1. **Two visitors writing at the same time.** The write path runs inside one transaction and the
   conflict rule is a database constraint, so the second write is refused rather than silently
   overwriting the first. A test reproduces the double write.
2. **A number that only ever looked right.** Money is stored as `numeric` and rounded once, at the
   boundary; a test pins the totals of a mixed basket including a zero-quantity line and a large one.
3. **A health check that could not fail.** It now runs `select 1` on every call and answers 503 with
   the failing dependency named, which is what makes the status page worth reading.

## Results, measured

Every number below is written by this project's own pipeline and shown on its status page; none of
them is typed into this document.

| Measure | Where it comes from |
| --- | --- |
| Tests, unit and end to end | the CI run named on the status page |
| Coverage | the coverage report of that run |
| p95 response time | the load test in that run |
| Backup restore | the restore drill in that run, table by table |
| Security | per-route staff check, write rate limit, security headers, request id |

## What is deliberately not there

No managed backups on the free tier, an in-process rate limiter that is per instance rather than
global, and cold starts on the serverless host. Each of those is written down in
`docs/DECISIONS.md` under "Limits of the free tier" instead of being papered over.

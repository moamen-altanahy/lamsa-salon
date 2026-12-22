# Technical decisions — Lamsa salon booking

## D-001 — Availability is computed, never stored

**Chosen.** `lib/schedule.js` builds the slot grid from opening hours, service duration, the 15-minute buffer and the
bookings already stored.
**Rejected.** A precomputed slot table refreshed on write.
**Why.** A stored grid is wrong the moment a booking is cancelled or a service duration changes, and then the page offers a
time the rules exclude.
**Cost.** Every availability request does the arithmetic; nine tests cover the grid instead of one table.

## D-002 — Double booking is prevented in the transaction

**Chosen.** A booking locks the stylist rows, re-checks the overlap and inserts inside one transaction; a second request for
the same stylist and slot gets HTTP 409.
**Rejected.** A unique constraint on (stylist, start) only, which misses overlapping intervals of different lengths.
**Why.** Two customers for one stylist at one time is the failure that kills trust in a booking system.
**Cost.** Bookings for one stylist serialise for the length of the transaction.

## D-003 — The cancellation policy is code, not a notice

**Chosen.** Free cancellation until 2 hours before the start, and the phone number on the booking must match; otherwise the
API refuses with the reason.
**Rejected.** A policy paragraph on the page with an honour system.
**Why.** A policy that is not enforced is a policy the salon argues about on the phone.
**Cost.** A customer who loses their phone cannot cancel, and staff need a way to do it for them.

## D-004 — Reports are SQL aggregates

**Chosen.** Today's active bookings, expected revenue, cancellations, no-shows, utilisation per stylist (booked minutes over
open minutes), the next seven days and the top services over 30 days are computed from the bookings.
**Rejected.** A daily totals table.
**Why.** One source of truth; a totals table drifts the first time a booking is edited.
**Cost.** Each report run aggregates over the booking rows.

## D-005 — Numbers on the status page come from the run

**Chosen.** `status.json` is written from the test, e2e and load outputs.
**Rejected.** Typed numbers.
**Why.** The page must describe the deployed code, including the coverage it actually has (63.4% statements).
**Cost.** CI needs write permission, and the commit carrying the numbers deploys.

## Limits of the free tier

- No restore drill recorded.
- No staging deployment with its own database.
- The front-end script is not covered by the suite, which is why statement coverage is 63.4%.

## D-006 - The pipeline deploys, not the host's git build

**Chosen.** The `deploy` job in CI runs `vercel deploy --prod` from the commit the tests just passed on,
after pulling in the `status.json` that the same run wrote. The project's Ignored Build Step is set to
`exit 0`, so the host no longer builds on push: there is one deployer and it has the numbers.

**Rejected.** Letting the host build on push and treating CI as a reporter only.

**Why.** The host's build starts the moment the push lands, minutes before CI can write `status.json`, so
the bundle it produces always carried the previous run's record: the deployed commit and the commit named
in `/status.json` disagreed. Worse, the `deploy` job had been silently doing nothing for weeks - the
`VERCEL_TOKEN` secret was empty, so it printed "the host deploys from the repository itself" and exited 0,
which is why every deployment on this project came from the git integration and the mismatch never went away.

**Cost.** A red CI run now means the site did not move. That is the intended reading: a stale page is
better than a page serving numbers nobody tested. Docs-only pushes are skipped by a gate so they do not
spend a deployment.

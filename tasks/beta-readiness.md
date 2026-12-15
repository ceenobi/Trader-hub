# Beta readiness

Assessment from 2026-12-15 (PRs #23-#33), for inviting the first real traders.
Scores and reasoning are in the conversation; this file is the working checklist.

**Verdict at that date:** closed beta with a punch list. Not ready for a public
"beta launch" until the company is registered and the Terms are in force.

## P0 - before the first 10 beta users

| # | Item | Owner | State |
| --- | --- | --- | --- |
| 1 | Create `privacy@ownashop.com` and prove it receives | owner | Not started - three documents already publish it |
| 2 | Run the data-request process | owner | Process written: [`data-request-process.md`](./data-request-process.md) |
| 3 | Register with the NDPC | owner | Prep notes: [`ndpc-registration.md`](./ndpc-registration.md) |
| 4 | Beta agreement users accept | owner + counsel | Draft: [`beta-agreement.md`](./beta-agreement.md) |
| 5 | Alert when the API is down or erroring | owner | **Done 2026-12-15** - health checks set on Render |
| 6 | One real Paystack dispute from the dashboard | owner | Logic is tested with signed webhooks; the provider path is not |

### Item 5 in detail

- Render's health check is set to `/health` (2026-12-15).
- `/health/ready` was added: it returns 503 when MongoDB is unreachable, so an
  uptime monitor can detect a broken API instead of a process that answers.
- Still to set up: an external uptime monitor on `/health/ready` and the client,
  Sentry DSNs on Render, and who receives the alerts. The full process is in
  [`operations-runbook.md`](./operations-runbook.md).

## P1 - during beta

- **Offline capture.** Payment capture while offline is now implemented
  (queue + idempotent replay) and a service worker caches the app shell, so a
  reload with no connection still opens the app. Still missing: the cached
  data itself, so an invoice page opened fresh offline shows an error instead
  of its records. Query persistence is the next step and is a privacy decision
  (customer records would sit on the device), so it needs the owner's call.
  The marketing page's "works offline" claim is true for the loaded app and
  the saved payment queue.
- Integration tests: **done** - `src/tests/` now covers tenant deletion
  (including Better Auth rows and another tenant's data) and payment reversal
  against a real MongoDB. They run in CI against a `mongo` service container
  and skip locally unless `TEST_MONGO_URI` is set.
- Support runbook: stuck payment, refused refund, suspended payments -
  **written** in [`operations-runbook.md`](./operations-runbook.md) §4.
- Social proof from beta traders (real quotes only).
- Review the PostHog funnel after the first weeks using `marketing_cta_clicked`.

## P2 - later

Self-service refunds, richer dunning, EU/UK representative, arbitration clause,
automated WhatsApp delivery.

## What is already solid

- Core loops work end to end on staging: stock across locations, invoices,
  Paystack payments into the trader's own account, refunds, chargebacks,
  suspension, account export and deletion.
- Auth hardening, tenant isolation, 122 server unit tests, CI on every PR.
- The account-deletion and ObjectId bugs found on staging are fixed.

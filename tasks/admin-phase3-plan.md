# Admin portal — Phase 3 build packet (support actions)

- **Status:** Implemented and locally verified (branch `feat/admin-support-actions` off `staging`); PR/CI and staging deploy pending
- **Date:** 2026-12-28
- **Base:** `staging` (`1248774`, Phase 2 controls + staff management)
- **Scope source:** Phase 3 support actions: safe webhook retry/replay,
  email queue retry/requeue, subscription/trial repair.
- **Scope boundary:** `staging`/`ojahub_staging`; production rollout requires
  explicit owner approval.

## Goal

Add four `super_admin`-only, confirmation-protected, reason-audited local
support actions that repair stuck state without calling any provider API and
without exposing customer data, email bodies/recipients, raw webhook payloads,
or secrets:

1. **Retry a failed webhook delivery locally** (`POST /v1/admin/webhook-events/:eventId/retry`)
   — re-runs the idempotent local payment processor for an `error`
   `charge.success` event whose `reference` still matches a pending local
   invoice `Payment` or `SubscriptionPayment`.
2. **Retry / requeue a failed email** (`POST /v1/admin/email-queue/:emailId/retry`)
   — dead failures (`retryCount >= maxRetries`) return to `queued` with a fresh
   retry budget; retrying failures become due immediately. The cron claims and
   sends; admin routes never send mail or touch `sending` rows.
3. **Reconcile a subscription with its local dates**
   (`POST /v1/admin/businesses/:tenantId/subscription/reconcile`) — derives the
   status from stored `trialStartedAt`/`trialEndsAt`/`currentPeriodEnd`/
   `willRenew`, backfills a missing `trialEndsAt` from `trialStartedAt`, and
   clears drift in both directions.
4. **Re-apply the latest succeeded local payment**
   (`POST /v1/admin/businesses/:tenantId/subscription/apply-payment`) — when a
   local `SubscriptionPayment` is `succeeded` and its `periodEnd` still covers
   now, restores the subscription's plan, paid status, period end and
   `lastPaymentReference` from that local row.

Every action is strict-Zod-validated, idempotent/no-op-safe (`{ changed }`),
returns `Cache-Control: no-store`, and writes exactly one audit row only on an
actual state change, with actor/IP/user-agent and safe primitive metadata.

## Non-goals

- No provider API calls (Paystack verify/replay, Brevo send, QStash workflow
  cancel) from admin routes. Webhook events keep their minimal metadata-only
  storage; no raw payloads, signatures, customer details or email content are
  stored, returned or logged.
- No synthetic `charge.success` event for `mismatch` outcomes or for event
  types whose fields were never stored (`subscription.create`,
  `invoice.payment_failed`, `subscription.disable`, disputes). Those stay
  manual provider-dashboard work; the retry endpoint returns `409`.
- Provider processors gain an opt-in `localOnly` option used only by support
  replay to commit local payment state while skipping post-commit side effects
  (QStash workflow cancellation, analytics, notifications, receipt email and
  the processor audit row). Default webhook/verification behavior is unchanged.
- No changes to cron claim/backoff semantics, chargeback rules, trial length or
  plan pricing.
- No `admin` role mutations (remains read-only); no new permission system.
- No bulk actions; one record per request.
- No new dependencies or redesign of admin pages.

## Permission & security contract

- Router-level admin guard stays `noStore, strictLimiter, verifySession,
  requireAdminCapability`. Each new mutation adds `requireSuperAdminCapability`
  before params/body validation; `admin` gets the existing `403
  ADMIN_SUPER_ADMIN_REQUIRED` response, non-staff/2FA/suspended/member-row
  accounts keep existing denials.
- Strict Zod schemas: `z.strictObject`, ObjectId path params, required trimmed
  reason `1..300`, exact confirmation phrase:
  - webhook retry: `RETRY`
  - email retry: `RETRY`
  - reconcile: `RECONCILE`
  - apply payment: `APPLY`
- Responses contain only `{ changed }` on success; messages differ for
  changed/no-op; no reason/PII/recipient/subject/error text echoed in the body.
- Audit actions (`AUDIT_GROUPS.platform`):
  - `webhook_event_retried` — `targetType: "webhook_event"`, metadata
    `{ reason, eventType, reference, outcome, processor }`.
  - `email_queue_retried` — `targetType: "email_queue"`, metadata
    `{ reason, mode: "requeued" | "retry_now", retryCount, maxRetries }`.
    Never recipient, subject, HTML or error text.
  - `subscription_repaired` — `targetType: "tenant"`, metadata
    `{ reason, operation: "reconcile" | "apply_payment", fromStatus,
    toStatus }` (+ `trialEndsAtRepaired` / `paymentReference` booleans/safe
    references as applicable; no customer PII).
- No audit row for denied/validation/404/409 requests or for no-ops.

## Service contracts

### `admin-webhook-retry.service.ts`

`retryWebhookEventService({ eventId, reason, actor })`:
- Missing event → `404 "Webhook event not found."`.
- `outcome !== "error"` → `409 "Only failed webhook deliveries can be retried."`
- `eventType !== "charge.success"` → `409 "This event cannot be replayed from
  local records. Use the provider dashboard if a replay is needed."`
- No `reference` → `409 "This delivery has no payment reference to reconcile."`
- Look up a pending local payment by `reference` (+ `provider: "paystack"`):
  - pending `SubscriptionPayment` first, then pending invoice `Payment`. If the
    event carries `tenantId`, the local record's tenant must match.
  - No pending local record → `{ success: true, changed: false }` with "This
    payment was already processed locally." when any local payment exists for
    the reference, else "No pending local payment needed replay.".
  - Build a minimal `payment.succeeded` event from the local record
    (`amount`/`amountKobo`, currency, `paidAt = event.createdAt` — the verified
    delivery time) and call the existing idempotent processor with
    `{ localOnly: true }`:
    - invoice: `processInvoicePaymentEvent(event, { localOnly: true })`
      (transaction + claim lease; skips workflow cancel, receipt email,
      notification and processor `payment_recorded` audit row);
    - subscription:
      `processProviderPaymentEvent(event, paystackProvider, { localOnly: true })`
      (transaction + duplicate-key retries; skips workflow cancel, analytics
      and notification; no provider call).
  - Result `applied` → `changed: true`; `duplicate`/`ignored` → `changed: false`
    (no-op message). `mismatch` is treated as no-op (defensive).
  - Only on `changed: true` write one `webhook_event_retried` audit row.

### `admin-email-retry.service.ts`

`retryEmailQueueEntryService({ emailId, reason, actor })`:
- Select only `status retryCount maxRetries nextRetryAt tenantId` — never `to`,
  `subject`, `html`, `lastError*`.
- Missing → `404 "Email queue entry not found."`.
- `sent` → `409 "This email was already sent."`; `sending` → `409 "This email
  is currently being sent. Wait for the delivery attempt to finish."`.
- `queued` → no-op `{ changed: false }`.
- `failed` with `retryCount >= maxRetries` (dead): atomic conditional update
  `{ _id, status: "failed", $expr: retryCount >= maxRetries }` → `$set {
  status: "queued", retryCount: 0 }`, `$max { maxRetries: 1 }` (zero-budget
  rows must satisfy the cron's `retryCount < maxRetries` filter),
  `$unset { lastError, lastErrorStack, nextRetryAt, failedAt }`; mode
  `"requeued"`.
- `failed` with `retryCount < maxRetries`: atomic conditional update for a
  future `nextRetryAt` (`nextRetryAt > now`) → `$set { nextRetryAt: now }`;
  mode `"retry_now"`. Already due (or missing `nextRetryAt`) → no-op.
- Re-read after a missed conditional update to distinguish a race (`sending`
  → 409, otherwise no-op).
- Only on change write one `email_queue_retried` audit row; tenantId carried
  from the email row when present.

### `admin-subscription-repair.service.ts`

`reconcileSubscriptionService({ tenantId, reason, actor })`:
- Tenant must exist (`404 "Business not found."`); subscription row must exist
  (`404 "Subscription not found."`).
- Compute target from local dates (`now`):
  - `trialing`: `trialEndsAt ?? (trialStartedAt ? getTrialEndsAt(trialStartedAt)
    : null)`; if that end is after `now` keep `trialing` (and set the derived
    `trialEndsAt` when missing); otherwise `expired`.
  - `active` / `past_due` / `non_renewing`: future `currentPeriodEnd` keeps the
    status; otherwise `expired`.
  - `expired`: future `currentPeriodEnd` → `willRenew === false ?
    "non_renewing" : "active"`; else future `trialEndsAt` → `trialing`; else
    keep `expired`.
  - `pending`: keep (checkout in progress).
- Atomic conditional update `{ _id, status: subscription.status }`; missed
  claim → no-op. `changed: false` when nothing differs.
- On change: one `subscription_repaired` audit row (`operation: "reconcile"`).
- No workflow cancellation or provider calls; trial workflow re-reads status
  and skips safely.

`applySubscriptionPaymentService({ tenantId, reason, actor })`:
- Tenant + subscription must exist as above.
- Find latest `SubscriptionPayment` for the tenant with `status: "succeeded"`,
  `periodEnd > now`, sorted by `periodEnd`/`paidAt`/`createdAt` desc.
- No covering payment → no-op `{ changed: false, message: "No succeeded local
  payment covers the current period." }`.
- Target: `planId = payment.planId`, `currentPeriodEnd = max(existing,
  payment.periodEnd)`, `lastPaymentReference = payment.reference`, status:
  `subscription.status === "non_renewing" ? "non_renewing" : "active"` and
  `willRenew = subscription.status !== "non_renewing"` — mirrors webhook
  activation, so only a currently `non_renewing` subscription stays
  non-renewing while a cancelled trial or expired row with a covering payment
  becomes active renewing (`cancelledAt` cleared, stale trial/dunning workflow
  run IDs unset).
- If all fields already match → no-op. Conditional update claiming the exact
  pre-state (status, planId, currentPeriodEnd, lastPaymentReference, willRenew,
  cancelledAt); only on change one `subscription_repaired` audit row
  (`operation: "apply_payment"`, safe `paymentReference`).

## Routes

All under the existing admin router (guards inherited):

- `POST /v1/admin/webhook-events/:eventId/retry`
- `POST /v1/admin/email-queue/:emailId/retry`
- `POST /v1/admin/businesses/:tenantId/subscription/reconcile`
- `POST /v1/admin/businesses/:tenantId/subscription/apply-payment`

New Zod schemas in `server/src/libs/validations.ts`:
`adminWebhookEventIdParamSchema`, `adminEmailQueueEntryIdParamSchema`,
`adminRetryWebhookEventSchema`, `adminRetryEmailQueueEntrySchema`,
`adminReconcileSubscriptionSchema`, `adminApplySubscriptionPaymentSchema`.

## Client

- Mirror types/API hooks in `client/src/types.d.ts`, `client/src/features/admin/api.ts`
  (`useAdminSupportAction` / dedicated hooks invalidating only the related
  admin queries: webhook retry → webhook events + operations + overview +
  audit; email retry → operations + overview + audit; subscription repair →
  business detail + businesses + overview + audit). Session is not
  invalidated on success.
- Shared `SupportActionDialog` (react-hook-form + zodResolver, reason textarea
  with counter, exact confirmation input, pending state, accessible modal,
  44px targets) and config/helpers in `client/src/lib/admin-support.ts` with
  tests.
- Mirror Zod schemas in `client/src/lib/validations.ts`.
- **Operations page**: each recent email failure gets a Retry button
  (`super_admin` only) whose dialog copy distinguishes requeue (dead) vs retry
  now (still retrying); **Webhook events panel**: eligible failed
  `charge.success` rows with a reference get a Retry button (`super_admin`
  only) with local-only explanation. Ineligible rows stay read-only with a
  short note.
- **Business detail**: new Subscription repair card (super_admin only
  actions: Reconcile status with dates, Re-apply latest payment; admin sees
  read-only note), showing current status, period/trial dates and a drift
  note when dates disagree with status.
- On success close dialog, toast server changed/no-op message, refetch affected
  queries; handle `ADMIN_SUPER_ADMIN_REQUIRED` and stale auth like Phase 2.

## Test plan

- New server integration suite `server/src/tests/admin-support-actions.integration.test.ts`
  registered in `server/package.json`:
  - access matrix for all four routes (anonymous, trader, `admin`, no-2FA,
    suspended, member-row staff, valid `super_admin`);
  - strict validation, confirmation, unknown-ObjectId 404, `no-store`, body
    only `{ changed }`;
  - webhook retry: invoice pending payment applies once + audit, second call
    no-op/no audit; subscription pending payment applies; non-error/unsupported
    event 409; no pending record no-op; tenant mismatch refused;
  - email retry: dead → requeued (status queued, retryCount 0, error fields
    unset) once + audit without recipient/subject/error; retrying future →
    due now without counter change; already-due/queued no-op; sending 409;
    response never leaks email content;
  - subscription reconcile: each status transition direction, trial end
    backfill, no-op, no-subscription 404, audit row; apply-payment: restore
    from succeeded local payment, non-renewing preserved, no covering payment
    no-op, idempotent second call, audit row.
- Client helper/dialog tests for `lib/admin-support.ts` (paths, configs,
  eligibility, request builder) and schema tests.
- Verification: `npx tsc --noEmit -p src/tsconfig.json` in `server/`; focused
  new tests + full server suite (if Mongo available); client `npm run lint`,
  `npm test`, `npm run build`.

## Rollout

1. Implement + verify on `feat/admin-support-actions`.
2. Update `Progress.md`, `DEPLOY.md`, `.agents/memory/decisions.md`/`lessons.md`.
3. Open PR into `staging`, wait for all CI checks, squash merge.
4. Verify Render `ownashop-staging` and Vercel preview deploy; live smoke with
   staging super admin (no secrets printed).
5. Production promotion + live mutation smoke require explicit owner approval.

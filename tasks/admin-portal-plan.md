# Admin portal — Phase 0 + Phase 1 build packet

- **Date:** 2026-12-24
- **Status:** Ready for human approval, then build
- **Scope:** Ownashop platform staff portal (Phase 0 prerequisites + Phase 1 read-only views)
- **Baseline:** Planner inspected source and docs only; no builds or tests were run. Treat `Progress.md`'s test count as a baseline to re-confirm, not a guarantee.
- **Plan file ownership:** Planner wrote only `tasks/**` and `.agents/**`. Builder owns everything below.

---

## Goal

Give Ownashop platform staff a separate, audited, read-only admin portal at `/admin` for operating the
business: platform overview KPIs and alerts, a searchable business directory and business 360 view,
per-business and global audit trails, and an operations-health view (webhooks, email queue, cron
heartbeats, integration configuration).

To make that portal safe, Phase 0 first installs the missing guardrails:

1. Platform staff are separate accounts with **no tenant membership** and only two staff roles
   (`admin`, `super_admin`). The first admin can only be created by a CLI command, never HTTP.
2. All admin routes check the **database on every request** for role, suspension and
   `twoFactorEnabled`; admins without 2FA are blocked behind a machine-readable gate.
3. Tenant-level suspension exists and is enforced everywhere: sign-in, app access, public invoice
   and statement pages, with session revocation. It is distinct from the existing
   `paymentsSuspendedAt` (which pauses only online payments; bank transfer keeps working).
4. Webhook deliveries are recorded in a minimal, TTL-bounded `webhook_events` collection with a
   normalized outcome, and the scheduled cron endpoints leave heartbeats for operations monitoring.

Phase 1 exposes **read-only** HTTP endpoints and client screens only. No Phase 1 button or API may
mutate a business, payment, subscription, email, webhook or staff account.

---

## Non-goals

- **No Phase 1 mutations.** No pause/resume online payments, suspend/restore business, AI toggle,
  stock/payment adjustment, webhook replay, email retry, data request handling, plan extension, or
  staff-management UI. Those are Phase 2.
- **No Phase 0 HTTP suspension or grant endpoints.** Suspension is applied through a service helper
  (and later a Phase 2 route); admin access is granted only by `npm run admin:grant`.
- **No live Paystack API calls from any admin screen.** Operations and alerts derive only from local
  MongoDB state. No `verifyTransaction`, subscription lookup, plan fetch or balance calls.
- **No new auth provider or 2FA library.** Admin login and enrollment reuse existing
  `/v1/auth/login` (marked `portal: "admin"` so only eligible staff can start a session) and
  `/v1/auth/2fa/*` endpoints and Better Auth's existing `twoFactor` setup.
- **No tenant-scoped customer/invoice detail browsing in admin.** Business 360 shows counts and the
  owner/team/billing summaries; it does not list customer PII, invoice line items or payment notes.
- **No self-service account deletion for staff accounts.** Owner self-service deletion stays as-is
  for traders. `super_admin` erasure of a trader (DSAR/legal path) is Phase 2, with re-auth and typed
  confirmation; this packet only notes model/API seams for it.
- **No cache changes to trader endpoints.** `cacheMiddleware` stays off all `/v1/admin/*` and all
  admin/personal reads.
- **No changes to the existing `paymentsSuspendedAt` chargeback flow** other than keeping it visually
  and semantically separate from tenant suspension.
- **No offline/PWA support for the admin portal.**

---

## User-facing outcome

**Platform staff (`admin`, `super_admin`)**

- Sign in at a separate `/admin/login` screen. If 2FA is on, they complete the existing second-factor
  challenge; if it is off, they land on a dedicated enrollment screen with QR, secret, backup codes
  and a confirm-code step before any admin page opens.
- Land on **Overview**: business counts, subscription mix, webhook health, email queue health, stale
  cron count and stale pending payments, a prioritized alert list, and the latest admin actions.
- Open **Businesses**: search by business name or owner name/email/phone, filter by standing
  (active / suspended / payments paused) and subscription status, paginate, then open a business 360
  page showing business status, owner, team, subscription and billing summary, and usage counts.
  Each business page includes recent activity from its audit trail and a link to its full history.
- Open **Audit**: global platform/trader audit trail when no business is selected, or a single
  business's trail when filtered. Filters, page and limit live in the URL. Every read leaves its own
  audit row.
- Open **Operations**: integration status as clear Configured / Not configured labels (never values),
  cron heartbeats with stale/error badges, email queue backlog and recent failures without
  recipients or bodies, webhook outcome counts for 24 hours, and a filterable/paginated webhook
  delivery list.
- Admin pages are clearly staff-only: dark ink chrome with lime active indicators, `noindex`, no
  trader sidebar, and a single Sign out action.

**Traders and the public**

- A trader browsing `/admin` or a signed-in non-admin hitting `/v1/admin/*` is denied with no admin
  data. Admin accounts have no tenant workspace or dashboard access.
- A blocked business sees a generic message: sign-in is refused ("This account cannot sign in. Please
  contact support."), app requests return a generic 403, and existing public bill/statement links
  return the ordinary not-found page (no "suspended" wording, no payment initialization).
- A business with only `paymentsSuspendedAt` (chargeback pause) can still sign in and use the app,
  its public bill still renders bank-transfer details, and online checkout stays blocked exactly as
  today.

---

## Acceptance criteria

Each criterion maps to implementation and verification. Test file names in parentheses refer to new
or updated tests described in the Test plan.

### Phase 0 — access, suspension, capture, heartbeats

**A1. Admin capability guard is DB-fresh and shared**
- [ ] `requireAdminCapability` (in `server/src/middlewares/auth.middleware.ts`) is the single guard
  for every `/v1/admin/*` route and `GET /v1/auth/users`. It loads the user from MongoDB each request
  and requires: fresh `role` in `admin | super_admin`, `isSuspended !== true`, fresh
  `twoFactorEnabled === true`, and **no `member` row at all** for the user. Anonymous → 401; any
  failure → 403 with the existing `{ success: false, message }` envelope.
- [ ] A user whose role is demoted, whose `isSuspended` is set, whose 2FA is disabled, or who is given
  a `member` row loses admin access on the **next request**, even with an existing session cookie.
- [ ] Admin responses shell-set `Cache-Control: no-store` (including guard errors) and no
  `cacheMiddleware` is mounted on admin routes. All admin routes (and `/v1/auth/users`) use
  `strictLimiter` before `verifySession`. (`admin-access.integration.test.ts`)
- [ ] A role-bearing staff user with 2FA off receives 403 with
  `details.code === "ADMIN_2FA_REQUIRED"`; this code is the only machine-readable gate signal.

**A2. Separate admin login and 2FA enrollment gate**
- [ ] `/admin/login` exists in its own shell, signs in through the existing `/v1/auth/login`
  with `portal: "admin"` and the existing 2FA verification endpoints, and never uses the trader
  auth layout. Non-staff accounts (and staff-role accounts with a `member` row) are refused by
  the server before any session or pending 2FA challenge is created: correct password returns
  403 `ADMIN_ACCESS_DENIED_MESSAGE` with no `Set-Cookie` session, wrong password stays a generic
  401, and no session row is written. (`admin-access.integration.test.ts`)
- [ ] A signed-in admin without 2FA is redirected to `/admin/setup-2fa`; that screen enrolls through
  `POST /v1/auth/2fa/enable` and `POST /v1/auth/2fa/confirm` (existing endpoints), shows QR, secret and
  backup codes once, and on success refreshes the session and returns to the requested admin route.
- [ ] No admin data page is reachable or calls `/v1/admin/*` before fresh 2FA is on; the server gate
  remains authoritative if the client is bypassed. (`admin-access.integration.test.ts`,
  `admin-guards.test.ts`, manual browser check)

**A3. CLI-only first admin bootstrap**
- [ ] `server/src/scripts/admin-grant.ts` + npm script `admin:grant` creates a verified staff account
  with **no `member`, `organization`, or `tenant` rows**, generates a strong one-time password, prints
  it once to stdout, and never logs it through pino or any file.
- [ ] The CLI accepts `--email`, `--name`, `--role admin|super_admin` (default `admin`) and
  `--dry-run`; it refuses any existing account that has any `member` row (active or removed);
  it promotes an existing member-less account **without changing its password**; it is explicit
  about "created" vs "promoted" vs "unchanged"; it writes an `admin_granted` audit row (system actor)
  on a real change and revokes the promoted user's sessions.
- [ ] No HTTP route can set `role` to `admin`/`super_admin`, and registration does not accept or infer
  a staff role. (`admin-grant.integration.test.ts`)

**A4. Tenant suspension is fully enforced and distinct from online-payment pause**
- [ ] `Tenant` gains `suspendedAt?: Date`, `suspendedReason?: string` (trim, max 300),
  `suspendedBy?: ObjectId` (ref `User`). Existing `paymentsSuspendedAt` /
  `paymentsSuspendedReason` are unchanged.
- [ ] A suspension helper sets the three fields, revokes every tenant member's sessions, and records
  `business_suspended`; a restore helper clears the fields and records `business_restored`. No HTTP
  route for either exists in Phase 0/1.
- [ ] `isSuspended` users and members of a suspended tenant cannot sign in through any route: password
  login preflight blocks before returning a 2FA challenge (or destroys a session just created),
  Better Auth's `session.create.before` hook refuses session creation for blocked accounts, and
  2FA-completion / backup-code flows cannot produce a usable session. Errors stay generic.
- [ ] `verifySession` checks the user fresh (role, `isSuspended`), and blocks an active member whose
  tenant has `suspendedAt`; `requireTenant` independently re-checks `tenant.suspendedAt`. `/v1/auth/me`
  and all tenant routes return 403 for blocked accounts. The client treats `/auth/me` 401/403 as no
  session and routes the visitor to login rather than crashing a guard.
- [ ] Public invoice page (`GET /pay/:token`), invoice payment initialization (`POST /pay/:token/pay`)
  and public statement (`GET /statement/:customerId/:token`) return the ordinary 404 page for a
  suspended tenant, before any pending payment is created and without calling Paystack.
  `Cache-Control: no-store` stays set.
- [ ] `paymentsSuspendedAt` still only blocks Checkout initialization while the public bill keeps
  rendering bank-transfer details; statements and app access are unaffected.
  (`admin-access.integration.test.ts`, `account-deletion.integration.test.ts`, existing
  `invoice-payment`/`customer-statement` regressions)

**A5. Audit vocabulary and admin read auditing**
- [ ] `AUDIT_ACTIONS` and `AUDIT_GROUPS.platform` add: `admin_overview_viewed`,
  `admin_businesses_listed`, `admin_business_viewed`, `admin_platform_audit_viewed`,
  `admin_operations_viewed`, `admin_webhook_events_viewed`, `admin_granted`, `business_suspended`,
  `business_restored`. (`libs/audit.test.ts` enforces every action belongs to one group)
- [ ] Every successful admin read records exactly one action: overview → `admin_overview_viewed`;
  businesses list → `admin_businesses_listed`; business detail → `admin_business_viewed`;
  per-business audit → `admin_tenant_audit_viewed` (existing); global audit → `admin_platform_audit_viewed`;
  operations → `admin_operations_viewed`; webhook events list → `admin_webhook_events_viewed`.
- [ ] Audit metadata contains no search text, tokens, secrets or customer PII; target ids are the
  inspected tenant/user where applicable.

**A6. Minimal webhook event capture**
- [ ] New `webhook_events` collection stores one row per valid Paystack webhook delivery:
  `provider: "paystack"`, normalized `eventType` (max 80), optional `reference` (max 100), optional
  `tenantId`, `outcome` in `applied | duplicate | ignored | mismatch | error`, and `createdAt` with a
  30-day TTL index. It stores **no raw body, signature, headers, customer email/name or secrets**.
- [ ] `processProviderPaymentEvent`, `processInvoicePaymentEvent` and `processChargebackEvent` return
  structured results instead of `void`, keeping every existing side effect and log unchanged.
  `ignored` covers non-applicable/unmatched events; `duplicate` covers replays/already-final states;
  `mismatch` covers amount/currency/customer/invoice mismatches; `applied` covers state changes;
  `error` is recorded if a processor throws, after which the existing error propagation (500) stays.
- [ ] Unsupported/unknown normalized events are still acknowledged 200 and recorded as `ignored`
  with the raw event name (sanitized/truncated) so operations can see them.
- [ ] Event capture is best-effort: a failure to write `webhook_events` logs a warning and never
  fails the webhook response. Tenant deletion removes rows with that `tenantId`.
  (`webhook-capture.integration.test.ts`, updated `http-core` webhook regressions)

**A7. Cron heartbeats**
- [ ] New `cron_heartbeats` collection holds one row per job (`email`, `subscriptions`,
  `notifications`, `uploads`, `low-stock`) with `status: "ok" | "error"`, `ranAt`, `durationMs`,
  optional `summary` (numbers only), optional truncated `error` (max 200). Heartbeat writes are
  best-effort and never change cron responses.
- [ ] All five protected cron endpoints (`/cron-email`, `/cron-subscriptions`,
  `/cron-notifications`, `/cron-uploads`, `/cron-low-stock`) update their row on success and on
  thrown error via one shared wrapper. (`operations-health.integration.test.ts`)

### Phase 1 — read-only admin API and portal

**A8. Admin API shape and safety**
- [ ] Endpoints implemented: `GET /v1/admin/overview`, `GET /v1/admin/businesses`,
  `GET /v1/admin/businesses/:tenantId`, `GET /v1/admin/audit` (existing path, `tenantId` now optional:
  present = per-business, absent = global), `GET /v1/admin/operations`, `GET /v1/admin/webhook-events`.
- [ ] All use Zod in `src/libs/validations.ts` (`strictObject` for query/params), thin controllers with
  `tryCatchFn`, services returning explicit results, existing success/error envelope, `no-store`,
  `strictLimiter`, fresh `requireAdminCapability`.
- [ ] No endpoint accepts POST/PATCH/PUT/DELETE for admin resources. No admin service calls Paystack
  HTTP APIs. No endpoint returns env values, plan codes, provider secrets, password hashes,
  full webhook payloads, customer PII lists, email bodies or recipient addresses.
- [ ] Invalid ObjectIds/query values return 400 validation details; unknown business returns 404
  "Business not found."; timestamps serialize as ISO strings. (`admin-portal.integration.test.ts`)

**A9. Overview**
- [ ] Response matches the contract below: KPI counters, alert list built by a pure testable rule
  function, and up to 10 recent admin-activity audit rows.
- [ ] Alert rules cover webhook errors, webhook mismatches, webhook silence, stale pending payments,
  `past_due` subscriptions, subscription-status drift, email backlog/dead failures, stale cron
  heartbeats and suspended businesses. No live provider call is made.
  (`admin-alerts.test.ts`, `admin-portal.integration.test.ts`)

**A10. Businesses directory and 360 detail**
- [ ] Directory supports `search` (business name, owner name/email/phone; escaped regex, max 100
  chars), `status` (`active | suspended | payments_paused`), optional `subscriptionStatus`, `page`,
  `limit`, returning `{ items, total, page, limit }` with owner summary, suspension fields,
  subscription summary and per-business store/team counts.
- [ ] Detail returns business profile/status, owner, team (masked to safe admin fields), subscription,
  counts and recent subscription billing rows; secrets/provider codes are returned only as
  `providerSubscriptionCodePresent` / `providerCustomerCodePresent` booleans.
  (`admin-portal.integration.test.ts`)

**A11. Audit trails**
- [ ] `GET /v1/admin/audit` keeps existing filters and adds optional `tenantId`. With `tenantId` it
  scopes strictly to that tenant and records `admin_tenant_audit_viewed`; without it, it queries all
  audit rows (tenant and platform), resolves tenant names for rows, and records
  `admin_platform_audit_viewed`. Both return `{ items, total, page, limit }`.
- [ ] Platform items include optional `tenant: { id, name } | null` so the global view can identify
  rows; tenant-scoped responses remain backward compatible. Actor resolution stays as existing.
  (`admin-portal.integration.test.ts`)

**A12. Operations health**
- [ ] Returns integration booleans only, cron heartbeat rows with computed `stale`, email counts
  (`queued`, `sending`, `failed`, `dead`), oldest queued time, recent failure rows (no `to`, subject
  or HTML), 24-hour webhook totals by outcome, last webhook receipt time, and recent webhook events.
- [ ] `GET /v1/admin/webhook-events` supports `outcome`, `eventType`, `tenantId`, `reference`, `from`,
  `to`, `page`, `limit` and returns `{ items, total, page, limit }` with tenant summary.
  (`operations-health.integration.test.ts`)

**A13. Admin client**
- [ ] `/admin` is a top-level route branch with its own root (SEO provider, error boundary), login,
  2FA enrollment, shell layout and lazy pages; every route has `handle.seo` with `noindex: true`.
  Unknown `/admin/*` paths show an admin not-found page inside the admin shell.
- [ ] Client guards: unauthenticated → `/admin/login?redirectTo=...`; non-admin signed-in user →
  trader app or access-denied without admin chrome; a tenant member with a staff-role user row is
  treated as a trader and stays in `/dashboard`, never redirected to admin routes; admin without
  2FA → `/admin/setup-2fa`; admin with 2FA → allowed. Trader guards redirect real staff accounts
  (role + no `member` row / empty `tenantId`) to `/admin` (or `/admin/setup-2fa`) and never into
  onboarding/dashboard.
- [ ] Screens: Overview, Businesses (URL state for search/status/subscription/page/limit), Business
  detail (with recent activity + link to full history), Audit (URL state + optional `tenantId`),
  Operations (integrations, crons, email, webhooks with URL state for webhook filters/page).
- [ ] Distinct shell/nav, mobile-first layout, 44px touch targets, visible focus, accessible names,
  `DataTable`/`StatBlock`/`Badge`/`EmptyState`/`Skeleton` primitives, tokens from `DESIGN.md`
  (`bg-card`, `text-muted-foreground`, `bg-ink-950`, lime active indicator), loading/empty/error
  states, and sonner toasts for action errors. (`admin-guards.test.ts`, `admin-filters.test.ts`,
  `npm run lint`, `npm run build`)

**A14. Tests and docs**
- [ ] All new test files are added explicitly to `server/package.json`'s `test` script; new
  integration files use one `connectTestDb()` connection per file and drop their throwaway database.
- [ ] Existing tests that assumed a tenant owner with `role: "admin"` could call admin endpoints are
  updated to the new staff-account rule (see Test plan).
- [ ] `Progress.md` and `.agents/memory/decisions.md` reflect shipped behavior; `DEPLOY.md` documents
  `admin:grant` and the new optional admin env assumptions if any. No secrets in docs.

---

## Proposed approach

### Implementation principles

- **Guardrails first, screens second.** Phase 0 lands schema, guards, suspension, capture, and
  heartbeats with tests; Phase 1 adds read-only endpoints and the portal on top.
- **One authoritative check per boundary.** Express middleware decides HTTP access from fresh DB
  state; the client only mirrors that state for UX and never gates security.
- **Server owns contracts.** Zod schemas in `server/src/libs/validations.ts`, thin controllers,
  services returning explicit `{ success: true, ... } | { success: false, status, message }` results,
  and the existing success/error envelope. No new response wrapper.
- **No cache on admin or personal data.** No `cacheMiddleware` on `/v1/admin/*`; every admin route
  sets `Cache-Control: no-store` before any middleware that can respond (including 429/401/403).
- **Read-only Phase 1.** Every admin endpoint is a `GET`. There are no admin mutations in this
  packet; the Phase 0 suspension helpers exist as services only until Phase 2 wires routes.
- **Reuse before inventing.** Better Auth login/2FA, `strictLimiter`, `sendErrorResponse`
  `details`, `recordRequestAudit`, `connectTestDb`, `http-harness`, `StatBlock`, `DataTable`,
  `Badge`, `EmptyState`, `Skeleton`, and the existing token palette from `DESIGN.md`.
- **Operations truth from local state.** No admin request calls Paystack, Brevo, QStash, Cloudinary,
  Upstash, or any external API. "Configured" means the env/helper says so; health means MongoDB
  rows written by our own handlers/jobs.

---

### Data model

All new server models live in `server/src/models/` and are app-owned collections. No migration is
required for existing documents: missing optional fields mean "not suspended" or "no heartbeat yet".

#### 1. Tenant suspension (distinct from online-payments pause)

`server/src/models/tenant.model.ts` — add to `ITenant` and `TenantSchema`:

| Field | Type | Notes |
| --- | --- | --- |
| `suspendedAt` | `Date` | Set only by tenant suspension. Presence = full business block. |
| `suspendedReason` | `string` | Trimmed, `maxlength: 300`. Required by the suspension service. |
| `suspendedBy` | `ObjectId` ref `"User"` | The staff user who applied the suspension. |

Rules:

- **`suspendedAt` (new)** blocks sign-in, app access, and public invoice/statement/payment pages.
- **`paymentsSuspendedAt` (existing, unchanged)** pauses online payments only (chargeback flow).
  Bank-transfer details and app access keep working. Never set/clear one from the other.
- **`Tenant.isActive` (existing, unchanged)** keeps its current meaning; do not overload it.
- Restore uses `$unset: { suspendedAt: 1, suspendedReason: 1, suspendedBy: 1 }` (not `null`), so
  queries use `suspendedAt: { $exists: true, $ne: null }`.
- Add an optional non-unique index on `{ suspendedAt: 1 }` (small collection; safe to skip in
  environments where index builds are disabled; query correctness must not depend on it).

#### 2. Staff accounts (no new auth collection)

Staff remain rows in Better Auth's `user` collection (viewed through
`server/src/models/auth-user.model.ts`). No new fields are required.

- Two staff roles only: `admin` and `super_admin` (`USER_ROLES` already contains both).
- A staff account is valid only with **zero rows in `member`** (active or removed), no
  `organization` row, and no `tenants` row. `GET /v1/admin/*` and `GET /v1/auth/users` enforce this
  fresh on every request.
- Staff accounts are always created or promoted by `npm run admin:grant` (below), verified
  (`emailVerified: true`), and never by HTTP registration, OAuth, invitation, or role update.
- `isSuspended` on the user stays the per-account flag; tenant suspension is checked from
  `tenants.suspendedAt` through the member row. Either blocks sign-in and app access.
- `twoFactorEnabled` is owned by Better Auth's `twoFactor` plugin. The admin guard requires it
  fresh; the portal uses existing `/v1/auth/2fa/enable` + `/v1/auth/2fa/confirm` to enroll.

#### 3. `webhook_events` — minimal delivery capture

New `server/src/models/webhook-event.model.ts`, collection `webhook_events`, `strict: true`.

```ts
export const WEBHOOK_OUTCOMES = [
  "applied",
  "duplicate",
  "ignored",
  "mismatch",
  "error",
] as const;
export type WebhookOutcome = (typeof WEBHOOK_OUTCOMES)[number];

export interface IWebhookEvent extends Document {
  provider: "paystack";
  eventType: string; // normalized event type, or sanitized raw event name when unsupported
  reference?: string; // payment/invoice reference when present
  tenantId?: Types.ObjectId; // ref "Tenant", when resolved from local state
  outcome: WebhookOutcome;
  createdAt: Date;
}
```

- Bounds: `eventType` trimmed `maxlength: 80`; `reference` trimmed `maxlength: 100`; `outcome`
  enum `WEBHOOK_OUTCOMES`; `provider` defaults `"paystack"`.
- **Never stored:** raw request body, headers, signature, customer name/email, checkout URL,
  authorization metadata, stack traces, env values, or secrets.
- Indexes: `{ createdAt: 1 }` TTL `expireAfterSeconds: 60 * 60 * 24 * 30` (30 days);
  `{ outcome: 1, createdAt: -1 }`; `{ tenantId: 1, createdAt: -1 }`;
  `{ eventType: 1, createdAt: -1 }`.
- Removal: `deleteTenantData` in `account.service.ts` deletes `webhook_events` with that
  `tenantId`; platform-level rows without `tenantId` remain until TTL. Add to
  `account-deletion.integration.test.ts`.
- **Outcome aggregation** (pure helper `server/src/libs/webhook-outcome.ts`, unit-tested):
  precedence `error > mismatch > applied > duplicate > ignored`. One row per valid delivery,
  using the highest-precedence processor result; `eventType` is the normalized event type, or a
  bounded sanitized raw `event` string for unsupported events; `reference` and `tenantId` come
  from the first processor result that resolved them (prefer `applied`/`mismatch`/`duplicate`
  results, else any non-empty). This keeps one meaningful row for a `charge.success` delivery
  that is both a subscription payment and (for other references) an invoice payment.

Processor result contract (`server/src/types/webhook.ts`, shared by the three processors):

```ts
export type WebhookProcessorResult = {
  processor: "subscription" | "invoice" | "chargeback";
  outcome: WebhookOutcome;
  eventType: string; // normalized, e.g. "charge.success" or "charge.dispute.create"
  reference?: string;
  tenantId?: string;
};
```

- Every processor returns a result instead of `void` for handled and ignored events; an
  unexpected thrown error is caught in the controller, recorded as `outcome: "error"`, and
  **re-thrown** so the existing 500/error middleware behavior is unchanged.
- If one processor throws, later processors do not run (preserves current sequencing) and the
  error row is still best-effort written.
- If `normalizeWebhookEvent` returns `null` for a validly signed delivery, record one `ignored`
  row with the sanitized raw `event` name (or `"unknown"`), no reference/tenant, and still return
  the existing `200 { received: true }`.
- Capture happens only after signature verification. Invalid/missing raw body/signature or
  unconfigured Paystack key records nothing.
- Event write failures are logged as a warning and swallowed; webhook response/behavior never
  changes because of `webhook_events`.

#### 4. `cron_heartbeats` — one row per scheduled job

New `server/src/models/cron-heartbeat.model.ts`, collection `cron_heartbeats`, `strict: true`.

```ts
export const CRON_JOBS = [
  "email",
  "subscriptions",
  "uploads",
  "low-stock",
  "notifications",
] as const;
export type CronJob = (typeof CRON_JOBS)[number];

export interface ICronHeartbeat extends Document {
  job: CronJob;
  status: "ok" | "error";
  ranAt: Date;
  durationMs: number;
  summary?: Record<string, number>; // numeric counts only, keys <= 10, depth <= 2
  error?: string; // truncated/sanitized max 200, no secrets or stack
}
```

- Unique index on `{ job: 1 }`; upsert one row per job with `$set` on every run.
- Shared wrapper `server/src/libs/cron-heartbeat.ts`:
  `runCronWithHeartbeat(job, work)` runs `work()`, measures `durationMs`, writes
  `status: "ok"` + `numericSummary(result)` on success, writes `status: "error"` +
  truncated error message on thrown error, and re-throws so controllers/response shapes stay as
  they are. Heartbeat write failures log a warning and never fail the cron response.
- `numericSummary` walks plain objects only (no arrays, no strings, depth ≤ 2) and keeps finite
  numbers, capped at 10 keys. This yields safe counts such as `email.sent` or `processed` without
  leaking values.
- Wire all five existing protected cron endpoints (`GET`/`POST` where currently supported):
  `/cron-email` → `email`; `/cron-subscriptions` → `subscriptions`; `/cron-uploads` → `uploads`;
  `/cron-low-stock` → `low-stock`; `/cron-notifications` → `notifications`.
- Jobs whose service catches its own errors internally (e.g. `startEmailCron` returns zeros on a
  query failure) will record `ok`; that known limitation is noted under Risks. Do not restructure
  those jobs in this packet.

#### 5. Audit vocabulary additions

In `server/src/types/audit.ts`:

- `AUDIT_ACTIONS` adds: `admin_overview_viewed`, `admin_businesses_listed`,
  `admin_business_viewed`, `admin_platform_audit_viewed`, `admin_operations_viewed`,
  `admin_webhook_events_viewed`, `admin_granted`, `business_suspended`, `business_restored`.
- `AUDIT_GROUPS.platform` adds all nine (keeping existing `admin_users_listed` and
  `admin_tenant_audit_viewed`). `server/src/libs/audit.test.ts` enforces every action is in
  exactly one group, so this test must stay green.
- Existing `AuditLog` TTL (365 days) and schema stay unchanged. All new admin read rows use
  `actorRole` from `req.session.role` after the fresh admin guard, `actorId` = admin user id,
  and `ip`/`userAgent` from `recordRequestAudit`.

---

### Access control and suspension enforcement

#### Shared helpers and constants

- `server/src/types/auth.ts`: export `STAFF_ROLES = ["admin", "super_admin"] as const` and
  `isStaffRole(role: unknown): role is (typeof STAFF_ROLES)[number]`.
- `server/src/libs/auth-messages.ts` (or beside existing constants): single exports
  `BLOCKED_SIGN_IN_MESSAGE = "This account cannot sign in. Please contact support."`,
  `ADMIN_ACCESS_DENIED_MESSAGE = "Access denied. Admin access required."`, and
  `ADMIN_2FA_REQUIRED_CODE = "ADMIN_2FA_REQUIRED"`.
- `server/src/services/account-access.service.ts` — fresh DB access lookup shared by auth service,
  middleware, hooks, and public pages:
  - `getActiveMembership(userId)` → lean `{ organizationId, role, status }` or `null` (ignore
    removed members; preserve existing single-tenant behavior).
  - `isTenantSuspended(tenantId)` → boolean from
    `tenantModel.exists({ _id, suspendedAt: { $exists: true, $ne: null } })`.
  - `getSignInBlock(userId)` → `{ blocked: false } | { blocked: true, reason: "user_suspended" |
    "tenant_suspended", membership? }`, reading the user fresh and, for active members, their
    tenant's `suspendedAt`.
  - Pure tests for any non-DB mapping; integration tests exercise DB branches.

#### `session.create.before` hook (`server/src/config/auth.ts`)

The app also exposes Better Auth's own handler at `/api/auth/*`, so Express controllers alone
cannot be the only suspension gate. In the existing `databaseHooks.session.create.before`:

1. Resolve the user id (handle string/ObjectId with `idVariants`/existing pattern).
2. Read the fresh user's `isSuspended`; if true, throw
   `new APIError("FORBIDDEN", { message: BLOCKED_SIGN_IN_MESSAGE })` (`better-auth/api`).
3. Find the user's member row (native `member` collection, non-removed) and, if it exists, check
   the `tenants` collection for `suspendedAt`; if suspended, throw the same `APIError`.
4. Keep the existing behavior of setting `activeOrganizationId` from the member row for allowed
   sessions (staff have no member row, so it stays unset).

Result: password login, 2FA completion, backup-code login, email-OTP login, Google callback, and
direct Better Auth handler calls all fail before a session document is created for a blocked
account. No cookie is issued.

#### `loginUserService` and 2FA verification (`server/src/services/auth.service.ts`)

- `loginUserService` currently returns `twoFactorRequired` before checking `user.isSuspended`.
  New order:
  1. Look up user and call `auth.api.signInEmail` as today (keeps timing/credential behavior).
  2. If `!authResponse.ok`: if the user exists, `authResponse.status === 403`, and
     `getSignInBlock(user._id)` is blocked, destroy user sessions and return
     `{ success: false, status: 403, message: BLOCKED_SIGN_IN_MESSAGE }`; otherwise keep the
     existing generic 401 `GENERIC_LOGIN_ERROR`. (Invalid passwords never reach session creation,
     so they stay indistinguishable at 401.)
  3. If `authResponse.ok` and `signInBody.twoFactorRedirect`: run `getSignInBlock(user._id)`
     **before** returning `twoFactorRequired`; if blocked, destroy sessions and return 403
     `BLOCKED_SIGN_IN_MESSAGE` without returning `authResponse` (so the pending 2FA cookie is not
     forwarded).
  4. Normal success branch: re-check `getSignInBlock(user._id)`; if blocked, destroy sessions and
     return 403 `BLOCKED_SIGN_IN_MESSAGE` without forwarding cookies. Otherwise keep existing
     `lastLoginAt` update and `toSessionUser` behavior.
- `verifyLoginTwoFactorService` (TOTP/OTP) and `verifyLoginBackupService`:
  - On `!authResponse.ok`, inspect the Better Auth error body; when status is 403 and its message
    matches `BLOCKED_SIGN_IN_MESSAGE`, return `{ success: false, status: 403, message:
    BLOCKED_SIGN_IN_MESSAGE }`; otherwise keep the existing 400 "wrong or expired" message.
  - On success, if the response body exposes the signed-in user id, run `getSignInBlock` before
    returning and destroy sessions + return 403 if blocked (session hook remains the backstop for
    paths that don't expose it). Controllers forward cookies only on the success branch, as today.
- `getUserService`: negative results unchanged; `/v1/auth/me` is protected by `verifySession`
  below, so blocked accounts receive 403 before this service runs.

#### `verifySession`, `verifySessionAllowingBlocked`, and `requireTenant`

In `server/src/middlewares/auth.middleware.ts`:

- `verifySession`:
  - Authenticate from `req.auth ?? getRequestAuthSession(req)` as today.
  - Load the fresh user projection `role isSuspended name email emailVerified isOnboarded` from
    `authUserModel`; missing user → 401 generic.
  - Refresh `req.session.role` and `req.user` fields from the DB row (so demotions/suspensions
    take effect immediately; never trust the token's role).
  - Run `getSignInBlock(userId)`; if blocked, return 403 `"Access denied."` (generic; no account
    detail, no data). No admin or tenant handler runs.
- `verifySessionAllowingBlocked`: identical authentication/refresh but skips the blocked check.
  Used only by `POST /v1/auth/logout` so a blocked user can clear their own cookie; its controller
  destroys the session server-side via Better Auth. No other route may use it.
- `requireTenant`:
  - Keep the existing member lookup, removed-member 403, store scope resolution, and request
    context building.
  - After resolving `tenantId`, check `isTenantSuspended(tenantId)`; if true, return the same
    generic 403 `"Access denied."` before any route handler reads/writes tenant data. This is an
    independent second check (defense in depth and covers session refresh races).
- `requireAdmin` (weak synchronous session-role check) is replaced everywhere by
  `requireAdminCapability`; remove the old export to prevent accidental reuse.
- `requireAdminCapability` (new async middleware):
  1. Requires `req.session?.userId` (401 if somehow missing).
  2. Loads fresh `authUserModel.findById(userId).select("role isSuspended twoFactorEnabled name
     email emailVerified").lean()`.
  3. Rejects with 403 `ADMIN_ACCESS_DENIED_MESSAGE` when the user is missing, role is not
     `admin`/`super_admin`, `isSuspended === true`, or `memberModel.exists({ userId })` is truthy
     (any status, including removed).
  4. Rejects with 403 `"Two-factor authentication is required for admin access."` and
     `details: { code: "ADMIN_2FA_REQUIRED" }` when `twoFactorEnabled !== true`.
  5. Refreshes `req.session.role` and `req.user` from the fresh row, sets
     `Cache-Control: no-store`, and calls `next()`.
  - `sendErrorResponse(res, 403, message, { code: ADMIN_2FA_REQUIRED_CODE })` already produces
    `{ success: false, message, details: { code } }`; no response helper change is needed.
- Add a tiny `noStore` middleware (`server/src/middlewares/cache.middleware.ts` export or local
  helper) that sets `Cache-Control: no-store` and calls `next()`. Mount it first on the admin
  router and on `GET /v1/auth/users`.

#### Route protection matrix

| Route group | Middleware chain |
| --- | --- |
| `/v1/admin/*` (existing audit + new reads) | router-level `noStore`, `strictLimiter`, `verifySession`, `requireAdminCapability` → route `validateQuery`/`validateParams` → controller |
| `GET /v1/auth/users` | `noStore`, `strictLimiter`, `verifySession`, `requireAdminCapability` (unchanged controller; ensure its existing `admin_users_listed` audit row stays) |
| `POST /v1/auth/logout` | `verifySessionAllowingBlocked` (unchanged controller) |
| All other authenticated `/v1/*` routes | existing `verifySession` now enforces fresh user/tenant block |
| Tenant-scoped `/v1/*` routes | existing chain includes `verifySession` + `requireTenant` (fresh tenant suspension check) |
| Public `/pay/:token`, `/pay/:token/pay`, `/statement/:customerId/:token` | controller sets `Cache-Control: no-store`; services apply suspended-tenant 404 behavior |
| `/v1/auth/login`, `/v1/auth/2fa/verify-login`, `/v1/auth/2fa/verify-backup`, `/api/auth/*` | suspension checks in auth service and `session.create.before` hook |
| Cron routes `/cron-*` | `verifyCronSecret` unchanged; each controller wraps work in `runCronWithHeartbeat` |

`strictLimiter` is mounted **before** `verifySession` as required (the `/v1` app mount already
calls `attachAuthSession`, so the limiter can still key by session user when present). Applying
`strictLimiter` to every admin read (20 requests / 15 min in production) is intentionally strict
and is called out under Risks.

#### Admin 2FA gate — exact minimal behavior

- **Server:** `requireAdminCapability` returns 403 + `details.code = "ADMIN_2FA_REQUIRED"` whenever
  the fresh user has 2FA off. No admin endpoint has a bypass; no admin data is returned for that
  response.
- **Client guard:** the admin session middleware checks `session.role` and
  `session.twoFactorEnabled` from the single `getSessionQuery` source. Staff without 2FA are
  redirected to `/admin/setup-2fa`; they never mount the admin shell pages.
- **Enrollment screen:** `/admin/setup-2fa` keeps the staff session and uses the existing account
  settings pattern:
  1. `POST /v1/auth/2fa/enable` with `{ password }` (existing `strictLimiter`, `verifySession`,
     `twoFactorPasswordSchema`); show the returned TOTP URI/QR and manual secret plus backup codes
     once.
  2. `POST /v1/auth/2fa/confirm` with `{ code }`; on success invalidate the `["session"]` query,
     refresh the session, and navigate to `redirectTo` (validated internal path) or `/admin`.
  3. Offer "Sign out" and "Retry" states; show inline/server errors via `sonner`.
  4. If the session already reports `twoFactorEnabled: true`, redirect to `/admin`.
- **Login screen:** `/admin/login` uses the existing `/v1/auth/login` with `portal: "admin"` and
  second-factor endpoints (`/auth/2fa/verify-login`, `/auth/2fa/verify-backup`, plus
  `/auth/2fa/send-otp` when the account uses email codes). The server marks the login as
  staff-only: a non-staff account (or a staff role with a `member` row) gets 403
  `ADMIN_ACCESS_DENIED_MESSAGE` without any session cookie/session row when its password is
  correct, and a generic 401 when the password is wrong; no pending 2FA challenge is issued to
  it. On a client-side race where a successful session still resolves non-staff, immediately
  sign it out (`POST /v1/auth/logout`), clear the session query cache, and show
  "This account does not have admin access."; never expose admin pages or data. Client guards
  classify a session as staff only when it has a staff role **and** no tenant membership
  (empty `tenantId`), matching the server's zero-`member`-row rule; a staff-role business member
  is treated as a trader. If the account is eligible staff and `twoFactorEnabled` is false, go to
  `/admin/setup-2fa`; otherwise go to the validated `redirectTo` or `/admin`.
- **Bypass check:** even if a client navigates directly to `/admin/businesses` or calls
  `/v1/admin/*` with 2FA off, the server returns the 403 gate and the client redirects to
  `/admin/setup-2fa` when it sees that state.

#### CLI-only first admin bootstrap (`admin:grant`)

- New `server/src/scripts/admin-grant.ts`; add `"admin:grant": "tsx src/scripts/admin-grant.ts"`
  to `server/package.json` scripts. Usable as
  `npm run admin:grant -- --email <email> [--name "Full Name"] [--role admin|super_admin] [--dry-run]`.
- Behavior:
  1. Parse args with `node:util` `parseArgs`; validate email (lowercase/trim, existing
     `normalizeEmail`), non-empty name when creating, role enum default `admin`, reject unknown
     flags with a non-zero exit.
  2. Connect to MongoDB using existing config (`keys.ts` + connection helper pattern from other
     scripts), run required model inits (`user`, `member`), then close cleanly on all paths.
  3. Look up the account by normalized email and query `memberModel.exists({ userId })`.
     - If the account has **any** `member` row (active or removed) → exit non-zero with
       "This email belongs to a business account. Admin accounts must not be tenant members."
       Do not change the account.
     - If the account exists with staff role already equal to the requested role → report
       `unchanged`, no writes, no sessions revoked, no audit row.
     - If it exists with a lower role (`user` → requested staff role, or `admin` →
       `super_admin`) → promote role via a scoped update on the `user` collection, set
       `emailVerified: true`, revoke all sessions (`destroyUserSessions`), record
       `admin_granted` audit with `actorId: null`, `actorRole: "system"`, `targetType: "user"`,
       `targetId`, metadata `{ role: requestedRole, outcome: "promoted" }`, and report
       `promoted` with **password unchanged** (do not print or set a password).
     - If it exists with a higher role (`super_admin` when `--role admin`) → exit non-zero
       explaining the script will not demote; no writes.
     - If it does not exist → create via `auth.api.signUpEmail({ body: { email, name, password:
       generatedPassword } })` (this does not create an organization/member row; do **not** call
       `sendVerificationOTP`), then set `role: requestedRole`, `emailVerified: true`,
       `isOnboarded: false` via a scoped update, record `admin_granted` audit with
       metadata `{ role: requestedRole, outcome: "created" }`, and print the generated one-time
       password **once to stdout only**, with a warning to store it now and change it after
       first sign-in.
  4. `generatedPassword` uses `crypto.randomBytes(24).toString("base64url")` (strong, URL-safe,
     never logged through pino, never written to files, never emitted in `--dry-run`).
  5. `--dry-run` prints the planned action (`create` / `promote` / `unchanged` / `refuse`) without
     writes, password generation display, or audit rows.
  6. Audit row has no password, hash, or token. Script output never prints env values or
     connection strings.
- Export the core function (e.g. `grantAdmin({ email, name, role, dryRun, auth, models })`) so an
  integration test can invoke it without spawning a process; the CLI file only parses args,
  connects, calls it, prints the summary, and sets the exit code.
- No HTTP route can create/promote staff or alter `role`; registration schemas do not accept
  `role`, and OAuth signup never sets a staff role.

#### Tenant suspension service (Phase 0 seam; no HTTP route yet)

New `server/src/services/tenant-suspension.service.ts`:

```ts
type SuspensionActor = { actorId: string | null; actorRole: AuditActorRole };

suspendTenantService({ tenantId, reason, actor }): Promise<
  | { success: true; changed: boolean }
  | { success: false; status: 400 | 404; message: string }
>;

restoreTenantService({ tenantId, actor }): Promise<
  | { success: true; changed: boolean }
  | { success: false; status: 404; message: "Business not found." }
>;
```

- `suspendTenantService`:
  - Validates `reason` trimmed 1–300 chars (else `{ success: false, status: 400, message:
    "Enter a reason of up to 300 characters." }`).
  - Missing tenant → 404 `"Business not found."`.
  - Already suspended (`suspendedAt` set) → `{ success: true, changed: false }`; no audit row or
    session work (idempotent first state transition).
  - Otherwise `$set` `suspendedAt: new Date()`, `suspendedReason`, `suspendedBy: actor.actorId`
    (only when non-null; CLI/system actor may omit), gather tenant owner id + all member user ids,
    call `destroyTenantSessions(tenantKey, userIds)`, then record `business_suspended` with
    `tenantId`, `actorId: actor.actorId`, `actorRole: actor.actorRole`, `targetType: "tenant"`,
    `targetId`, summary `Suspended ${tenant.name}`, metadata `{ reason }`. Return
    `{ success: true, changed: true }`.
- `restoreTenantService`:
  - Missing tenant → 404; not suspended → `{ success: true, changed: false }`.
  - Otherwise `$unset` the three suspension fields, record `business_restored` with metadata
    omitted/empty, return `{ success: true, changed: true }`. Do not touch
    `paymentsSuspendedAt`/`paymentsSuspendedReason` or any sessions.
- Audit writes use audit failure isolation (existing `recordAudit` warnings) and contain no
  secrets. Phase 2 controllers will call these helpers with the authenticated staff actor; do
  not mount routes in Phase 0/1.

#### Public invoice and statement behavior under tenant suspension

- `getPublicInvoiceService` (`invoice-payment.service.ts`): after the invoice is found, call
  `isTenantSuspended(invoice.tenantId)`; if true return `null`. This happens **before** store,
  contact, pending-payment, or customer lookups. Existing controller renders
  `renderInvoiceNotFound()` with 404 (identical to an unknown token) and `Cache-Control: no-store`.
- `initializeInvoicePaymentService`: after the invoice lookup and **before** creating a pending
  `payments` row, check `isTenantSuspended(invoice.tenantId)`; if true return
  `{ success: false, status: 404, message: "Invoice not found." }`. No Paystack API call, no
  payment row. Controller renders `renderInvoiceError(result.message)` with status 404 and
  `Cache-Control: no-store` (same public not-found/error behavior as unknown token; wording is
  generic).
- `getPublicStatementService`: after validating the customer id and token (so invalid tokens stay
  indistinguishable 404), check `isTenantSuspended(customer.tenantId)`; if true return `null`.
  Controller renders `renderStatementNotFound()` with 404 and `Cache-Control: no-store`.
- **Do not change** `paymentsSuspendedAt` behavior: public invoice page still renders bank
  transfer details (`onlinePaymentEnabled: false`), and payment initialization still returns the
  existing paused-online-payments error. Add tests proving the two states are independent.
- Public invoice/statement pages never show "suspended", business status, or contact hints; they
  return the ordinary not-found HTML page.

#### Account deletion boundaries

- `deleteTenantData` deletes `webhook_events` rows matching `tenantId`. No new tenant-scoped data
  lives outside tenant collections and `webhook_events`; `cron_heartbeats` are platform-wide and
  must not be deleted.
- `DELETE /v1/auth/account` self-service stays limited to business owners. Add an explicit early
  rejection for staff roles (`admin`/`super_admin`) so an admin account cannot self-delete through
  the trader endpoint (403 generic, no deletion). Admin erasure is the Phase 2 `super_admin`
  DSAR/legal flow with re-auth + typed confirmation; do not build it now.
- Account export/retention behavior is unchanged except docs mention staff accounts are not
  tenant data.

---

### API contract

All admin endpoints live under `/v1/admin` in `server/src/routes/admin.routes.ts` and are
registered **after** the existing `/v1` session/global rate-limit mount (same as today). Router
order: `noStore`, `strictLimiter`, `verifySession`, `requireAdminCapability`, then per-route
`validateQuery`/`validateParams`, controller. Every endpoint is `GET`; any other method returns
the existing 404/405 behavior, and no admin mutation route exists.

Common conventions:

- Success: `{ success: true, message: string, body: ... }` via `sendSuccessResponse`.
- Failure: `{ success: false, message: string, details?: unknown }` via `sendErrorResponse`.
- All ids are strings; all timestamps are ISO-8601 strings (Mongoose `Date` serialized by JSON).
- Invalid ObjectIds or query values → 400 in the existing validation middleware format.
- Validation schemas live in `server/src/libs/validations.ts` as `strictObject(...)` and are
  registered on routes with `validateQuery` / `validateParams`. Query keys not listed are rejected.
- No admin route is wrapped in `cacheMiddleware`; `noStore` emits `Cache-Control: no-store` on
  every response including 429/401/403.
- Every successful read records exactly one audit row **after** the data is fetched and **before**
  the response is sent, using the audit action named per endpoint. Audit metadata contains no
  search/user text, tokens, raw webhook data, or secrets.

#### Shared response types (server types + mirrored in `client/src/types.d.ts`)

```ts
export type BusinessStanding = "active" | "suspended" | "payments_paused";

export type AdminAuditItem = AuditLogItem & {
  tenant: { id: string; name: string } | null;
};

export type AdminAlert = {
  code:
    | "webhook_errors"
    | "webhook_mismatches"
    | "webhook_silence"
    | "subscription_past_due"
    | "subscription_drift"
    | "stale_pending_payments"
    | "email_dead_failures"
    | "email_backlog"
    | "cron_stale"
    | "businesses_suspended";
  severity: "high" | "medium" | "low";
  title: string;
  message: string;
  count: number;
};

export type AdminWebhookEventItem = {
  id: string;
  provider: "paystack";
  eventType: string;
  reference: string | null;
  tenant: { id: string; name: string } | null;
  outcome: WebhookOutcome;
  createdAt: string;
};
```

`BusinessStanding` helper (shared server/client semantics):

- `suspended` if `tenant.suspendedAt` is present.
- else `payments_paused` if `tenant.paymentsSuspendedAt` is present.
- else `active`.

The three buckets are disjoint and exhaustive. `status=active` filter means neither field is set;
`status=suspended` means `suspendedAt` is set (regardless of `paymentsSuspendedAt`);
`status=payments_paused` means `suspendedAt` is absent and `paymentsSuspendedAt` is set.

#### 1. `GET /v1/admin/overview`

- Query: none (do not accept filters; unknown query → 400 via empty strict schema).
- Audit: `admin_overview_viewed`, `tenantId: null`, `targetType: "platform"`, summary
  `"Viewed the platform overview"`, metadata `{ alerts: alerts.length }`.
- Body:

```ts
{
  generatedAt: string;
  businesses: {
    total: number;
    active: number;
    suspended: number;
    paymentsPaused: number;
  };
  subscriptions: {
    total: number;
    byStatus: Record<SubscriptionStatus, number>; // all 6 statuses present, zero-filled
    pastDue: number;
    drift: number;
  };
  webhooks: {
    windowHours: 24;
    total: number;
    byOutcome: Record<WebhookOutcome, number>; // all 5 outcomes present, zero-filled
    lastReceivedAt: string | null; // latest webhook_events.createdAt, any age
  };
  email: {
    queued: number;
    sending: number;
    retryingFailed: number; // status failed, retryCount < maxRetries
    deadFailed: number; // status failed, retryCount >= maxRetries
    oldestQueuedAt: string | null; // oldest queuedAt among queued + retryingFailed
  };
  crons: {
    staleJobs: number;
    errorJobs: number;
  };
  stalePendingPayments: number; // Invoice payments: status pending, createdAt < now - 30 min
  alerts: AdminAlert[]; // severity high > medium > low, then code
  recentAdminActivity: AdminAuditItem[]; // latest 10 rows with actorRole admin/super_admin
}
```

- `subscriptions.drift` counts local subscription documents matching the drift rule below; no
  Paystack lookup.
- `recentAdminActivity` resolves tenant names for rows that have `tenantId`; platform rows have
  `tenant: null`. Excludes the audit row this request itself will write (recorded after fetch).
- `stalePendingPayments` counts `payments` rows only (`status: "pending"` and old `createdAt`);
  subscription checkout rows are intentionally excluded (abandoned card checkouts are common).
- KPI queries should run in parallel with lean `countDocuments`/aggregations and bounded
  `.limit(10)`/`.lean()` reads; no unbounded scans of tenant data.

**Alert rules** — pure `server/src/libs/admin-alerts.ts`:

Export constants and `buildAdminAlerts(snapshot, now = new Date()): AdminAlert[]`. Snapshot holds
only counts/dates described above, so unit tests cover every rule without a DB.

| Code | Severity | Trigger | `count` |
| --- | --- | --- | --- |
| `webhook_errors` | high | `webhooks.byOutcome.error > 0` in the last 24h | error count |
| `webhook_mismatches` | high | `webhooks.byOutcome.mismatch > 0` in the last 24h | mismatch count |
| `webhook_silence` | medium | at least one subscription in `trialing`/`active`/`past_due` **and** (`lastReceivedAt` is null or older than `WEBHOOK_SILENCE_HOURS = 48`) | count of those subscriptions |
| `subscription_past_due` | high | `subscriptions.pastDue > 0` | past-due count |
| `subscription_drift` | high | `subscriptions.drift > 0` | drift count |
| `stale_pending_payments` | medium | `stalePendingPayments > 0` (pending invoice payment older than `STALE_PENDING_PAYMENT_MINUTES = 30`) | stale count |
| `email_dead_failures` | high | `email.deadFailed > 0` | dead-failed count |
| `email_backlog` | medium | `(email.queued + email.retryingFailed) > 0` **and** `oldestQueuedAt` older than `EMAIL_BACKLOG_MINUTES = 15` | queued + retryingFailed |
| `cron_stale` | medium | any job is missing/stale (age > `CRON_STALE_MINUTES[job]`) or its latest `status === "error"` | count of jobs needing attention |
| `businesses_suspended` | low | `businesses.suspended > 0` | suspended count |

Subscription drift rule (pure `isSubscriptionDrifted(subscription, now)`):

- `active` / `non_renewing`: drift when `currentPeriodEnd` is missing or `<= now`.
- `trialing`: drift when `trialEndsAt` is missing or `<= now`.
- `expired`: drift when `currentPeriodEnd` exists and `> now`.
- `pending` / `past_due`: never drift here (`past_due` has its own alert).

Cron stale thresholds (`CRON_STALE_MINUTES`, from `DEPLOY.md` schedules):

| Job | Schedule | Stale after |
| --- | --- | --- |
| `email` | every 5–10 min | 30 min |
| `subscriptions` | hourly | 180 min |
| `uploads` | daily | 1560 min (26 h) |
| `low-stock` | daily | 1560 min (26 h) |
| `notifications` | every 15 min–hourly | 180 min |

A job with no heartbeat row is stale/needs attention; `staleJobs` counts missing or over-age jobs,
`errorJobs` counts jobs whose latest status is `error`.

#### 2. `GET /v1/admin/businesses`

- Query schema `adminListBusinessesQuerySchema` (`strictObject`):
  - `search?: string` trimmed, length 1–100. Case-insensitive, regex-escaped; matches business
    `name` OR owner user `name`/`email`/`phone`.
  - `status?: "active" | "suspended" | "payments_paused"` (standing, semantics above).
  - `subscriptionStatus?: SubscriptionStatus` (enum from `SUBSCRIPTION_STATUSES`).
  - `page?: number` integer min 1 max 1,000,000, default 1.
  - `limit?: number` integer min 1 max 100, default 20.
- Behavior:
  - Resolve search matches in two bounded steps: find owner users matching escaped regex on
    `name`/`email`/`phone` → ids; build tenant filter `$or: [{ name: regex }, { owner: { $in:
    ownerIds } }]`. Escape all regex metacharacters; never pass raw user input to `RegExp`.
  - Apply standing filter as field presence/absence conditions above.
  - Apply `subscriptionStatus` by resolving tenant ids from `subscriptionModel.find({ status,
    tenant: { $in: candidateIds } }).distinct("tenant")` or equivalent; combine filters before
    counting/paging tenants.
  - Sort tenants `createdAt: -1, _id: -1`; page on tenants; then load owners, subscriptions, and
    counts for only the page's tenant ids in parallel (no N+1 per row).
  - `counts.stores` = active locations (`archivedAt` absent); `counts.members` = non-removed
    members (`status !== "removed"`).
- Audit: `admin_businesses_listed`, `tenantId: null`, `targetType: "platform"`, summary
  `"Viewed the business directory"`, metadata `{ page, limit, rows, total, hasSearch, status?,
  subscriptionStatus? }` (omit undefined keys; never include search text).
- Body:

```ts
{
  items: Array<{
    id: string;
    name: string;
    createdAt: string;
    status: BusinessStanding;
    suspendedAt: string | null;
    suspendedReason: string | null;
    paymentsSuspendedAt: string | null;
    paymentsSuspendedReason: string | null;
    owner: { id: string; name: string; email: string; phone: string } | null;
    subscription: {
      status: SubscriptionStatus | null;
      planId: BillingPlanId | null;
      currentPeriodEnd: string | null;
      trialEndsAt: string | null;
      willRenew: boolean | null;
    };
    counts: { stores: number; members: number };
  }>;
  total: number;
  page: number;
  limit: number;
}
```

#### 3. `GET /v1/admin/businesses/:tenantId`

- Params: `adminTenantIdParamSchema` (`tenantId` 24-hex ObjectId).
- Missing tenant → 404 `"Business not found."` (same wording for malformed-but-valid unknown id).
- Load in parallel: tenant, owner user, subscription, member rows + their users, counts
  (stores active/total; products; customers; invoices; pending invoice payments), latest 10
  subscription payments, latest 5 tenant audit rows via `listTenantAudit(tenantId, { page: 1,
  limit: 5 })` (or a dedicated lean query using the same shaping helper).
- Audit: `admin_business_viewed`, `tenantId`, `targetType: "tenant"`, `targetId: tenantId`,
  summary `Viewed ${tenant.name}`, metadata `{ team: team.length, recentPayments:
  recentPayments.length }`.
- Body:

```ts
{
  business: {
    id: string;
    name: string;
    createdAt: string;
    updatedAt: string;
    isActive: boolean;
    status: BusinessStanding;
    suspendedAt: string | null;
    suspendedReason: string | null;
    suspendedBy: { id: string; name: string } | null;
    paymentsSuspendedAt: string | null;
    paymentsSuspendedReason: string | null;
    lostChargebackCount: number;
    aiEnabled: boolean;
  };
  owner: {
    id: string;
    name: string;
    email: string;
    phone: string;
    emailVerified: boolean;
    isSuspended: boolean;
    twoFactorEnabled: boolean;
    lastLoginAt: string | null;
    createdAt: string;
  } | null;
  team: Array<{
    id: string; // member row id
    userId: string;
    name: string;
    email: string;
    role: string; // owner | manager | staff (existing values)
    status: string; // active | removed
    joinedAt: string;
  }>;
  subscription: {
    status: SubscriptionStatus;
    planId: BillingPlanId;
    provider: string;
    currentPeriodEnd: string | null;
    trialStartedAt: string | null;
    trialEndsAt: string | null;
    willRenew: boolean;
    cancelledAt: string | null;
    providerSubscriptionCodePresent: boolean;
    providerCustomerCodePresent: boolean;
  } | null;
  counts: {
    stores: { total: number; active: number };
    products: number;
    customers: number;
    invoices: number;
    pendingPayments: number;
  };
  recentPayments: Array<{
    id: string;
    reference: string;
    planId: BillingPlanId;
    amount: number; // kobo, same as existing billing history; use formatKobo
    currency: "NGN";
    status: "pending" | "succeeded" | "failed";
    paidAt: string | null;
    periodEnd: string | null;
    createdAt: string;
  }>;
  recentActivity: AdminAuditItem[]; // latest 5 for this tenant, tenant summary included
}
```

- Never return `providerSubscriptionCode`, `providerCustomerCode`, raw Paystack plan codes, card
  authorization data, password hashes, tokens, or customer lists. The two `...Present` booleans are
  the only provider-code exposure.
- `team` lists member rows (including removed) so support can see access history; cap at 100 rows
  and add `teamTruncated: boolean` if the count exceeds the cap? Simpler: include all member rows
  (Nigerian SME teams are small) — if implementation chooses a cap, it must expose a
  `teamTruncated` flag; do not silently truncate.

#### 4. `GET /v1/admin/audit` (extend existing endpoint)

- Query schema `adminListAuditQuerySchema` in `validations.ts`:
  - Existing keys unchanged: `group`, `action`, `actorId`, `from`, `to`, `page` (default 1, max
    1,000,000), `limit` (default 20, max 100), plus `from <= to` refinement.
  - **`tenantId` becomes optional** (24-hex ObjectId when provided).
- Behavior when `tenantId` is present (per-business, existing):
  - Verify tenant exists (`select("name")`); missing → 404 `"Business not found."`.
  - Call existing `listTenantAudit(tenantId, query)`; attach `tenant: { id, name }` to each item
    so the response matches `AdminAuditItem` (additive, backward compatible).
  - Audit `admin_tenant_audit_viewed` with `tenantId`, `targetType: "tenant"`, `targetId:
    tenantId`, summary `Viewed the activity trail of ${tenant.name}`, metadata `{ rows, total }`.
- Behavior when `tenantId` is absent (global/platform, new):
  - New `listPlatformAudit(query)` in `audit.service.ts` (no tenant constraint): filter with the
    same `group`/`action`/`actorId`/date builder used by `listTenantAudit`, sorted `createdAt:
    -1, _id: -1`, paginated, total counted, actors resolved in one query as today.
  - Resolve tenant names for unique non-null `tenantId` values on the returned page via one
    `tenantModel.find({ _id: { $in: ids } }).select("name")`; platform rows (`tenantId` absent)
    get `tenant: null`; deleted tenants resolve to `null` (row still shown).
  - Audit `admin_platform_audit_viewed`, `tenantId: null`, `targetType: "platform"`, summary
    `"Viewed the platform audit trail"`, metadata `{ rows, total }`.
- Body (both modes):

```ts
{
  items: AdminAuditItem[]; // AuditLogItem + tenant summary (null for platform rows)
  total: number;
  page: number;
  limit: number;
}
```

- Response includes the audit row written by **this** request? No — the read is audited after the
  query, so it appears on the next read (matches existing behavior).
- Existing audit row shape (`actor`, `actorRole`, `action`, `summary`, `metadata`, `ip`,
  `userAgent`, `createdAt`) is unchanged; only `tenant` is additive.

#### 5. `GET /v1/admin/operations`

- Query: none.
- Audit: `admin_operations_viewed`, `tenantId: null`, `targetType: "platform"`, summary
  `"Viewed operations health"`, metadata `{ jobs: 5 }`.
- Body:

```ts
{
  generatedAt: string;
  integrations: {
    paystack: boolean; // PAYSTACK_SECRET_KEY non-empty
    paystackPlans: boolean; // all three PAYSTACK_PLAN_* non-empty
    brevo: boolean; // BREVO_API_KEY non-empty
    qstash: boolean; // isWorkflowConfigured()
    upstashRedis: boolean; // UPSTASH_REDIS_REST_URL && UPSTASH_REDIS_REST_TOKEN
    upstashVector: boolean; // UPSTASH_VECTOR_REST_URL && UPSTASH_VECTOR_REST_TOKEN
    cloudinary: boolean; // isCloudinaryConfigured()
    googleOAuth: boolean; // GOOGLE_CLIENT_ID && GOOGLE_CLIENT_SECRET
    posthog: boolean; // POSTHOG_KEY non-empty
    sentry: boolean; // SENTRY_DSN non-empty
  };
  crons: Array<{
    job: CronJob; // fixed order: email, subscriptions, uploads, low-stock, notifications
    label: string; // "Email queue", "Subscriptions", "Uploads", "Low stock", "Notifications"
    lastRunAt: string | null;
    status: "ok" | "error" | null;
    durationMs: number | null;
    summary: Record<string, number> | null;
    error: string | null; // from heartbeat, max 200, no stack
    stale: boolean; // no heartbeat OR age > CRON_STALE_MINUTES[job]
    staleAfterMinutes: number;
  }>;
  email: {
    counts: { queued: number; sending: number; retryingFailed: number; deadFailed: number };
    oldestQueuedAt: string | null;
    recentFailures: Array<{
      id: string;
      status: "failed";
      retryCount: number;
      maxRetries: number;
      lastError: string | null; // truncated to 160 chars
      failedAt: string | null;
      queuedAt: string;
      createdAt: string;
    }>;
  };
  webhooks: {
    windowHours: 24;
    total: number;
    byOutcome: Record<WebhookOutcome, number>;
    lastReceivedAt: string | null;
    recentEvents: AdminWebhookEventItem[]; // latest 10, newest first
  };
}
```

- Integration booleans must be computed from `env`/existing helpers (`isWorkflowConfigured`,
  `isCloudinaryConfigured`) and returned as booleans only. **Never** return env names with values,
  account ids, key prefixes, plan codes, or URLs containing credentials.
- `email.counts`/oldest/recent failures share a service helper with the overview so both screens
  agree: `retryingFailed` = `status: "failed"` with `retryCount < maxRetries`; `deadFailed` =
  `status: "failed"` with `retryCount >= maxRetries` (Mongo aggregation `$expr` comparing fields).
  `sending` rows are reported as-is; stale `sending` recovery remains the email cron's job.
- Recent failures select only the listed fields; never select or return `to`, `subject`, `html`,
  or `lastErrorStack`. Truncate `lastError` server-side to 160 characters.
- `crons` returns one entry for every `CRON_JOBS` value even when no heartbeat exists
  (`lastRunAt/status/durationMs/summary/error` null, `stale: true`).
- `webhooks` uses the same 24-hour aggregation helper as the overview; `recentEvents` resolves
  tenant names for the 10 rows in one query.
- No admin operations/overview request invokes a provider SDK or fetches a remote URL.

#### 6. `GET /v1/admin/webhook-events`

- Query schema `adminListWebhookEventsQuerySchema` (`strictObject`):
  - `outcome?: WebhookOutcome` enum.
  - `eventType?: string` trimmed 1–80 (exact match on stored normalized/sanitized event type).
  - `tenantId?: string` 24-hex ObjectId (exact tenant).
  - `reference?: string` trimmed 1–100 (exact reference).
  - `from?: Date`, `to?: Date` (`z.coerce.date`), with `from <= to` refinement; inclusive range
    on `createdAt` consistent with audit filters.
  - `page` default 1 max 1,000,000; `limit` default 20 min 1 max 100.
- Query `webhookEventModel.find(filter).sort({ createdAt: -1, _id: -1 }).skip(...).limit(...)`
  plus `countDocuments(filter)` in parallel; resolve unique tenant names on the returned page in
  one query; lean only the stored fields.
- Body:

```ts
{
  items: AdminWebhookEventItem[];
  total: number;
  page: number;
  limit: number;
}
```

- Audit: `admin_webhook_events_viewed`, `tenantId: query.tenantId ?? null`, `targetType:
  query.tenantId ? "tenant" : "platform"`, `targetId: query.tenantId` when present, summary
  `"Viewed webhook delivery events"`, metadata `{ rows, total, outcome?, eventType?,
  hasReference, hasRange }` (omit undefined; never include the reference value).
- Never expose raw payloads, signatures, headers, checkout URLs, or customer details; only the
  normalized fields in `webhook_events`.

#### Admin server module layout

- `server/src/controllers/admin.controller.ts` — thin `tryCatchFn` handlers, one per endpoint,
  using Zod-inferred query/params types, service calls, `sendSuccessResponse` /
  `sendErrorResponse`, and `recordRequestAudit` for every successful read.
- `server/src/services/admin-overview.service.ts` — overview KPIs, alerts snapshot, recent admin
  activity (calls shared alert builder, subscription drift helper, email/webhook/cron helpers).
- `server/src/services/admin-business.service.ts` — directory list + business 360 detail.
- `server/src/services/admin-operations.service.ts` — integration booleans, cron health, email
  health, webhook 24h summary, webhook-events list; exports reusable helpers
  (`getWebhookSummary`, `getEmailHealth`) used by overview.
- `server/src/services/audit.service.ts` — add `listPlatformAudit` and keep `listTenantAudit`;
  optionally extract shared actor/tenant resolution helpers.
- `server/src/services/account-access.service.ts` — fresh membership/tenant-suspension lookups.
- `server/src/services/tenant-suspension.service.ts` — suspend/restore helpers.
- `server/src/libs/admin-alerts.ts`, `server/src/libs/webhook-outcome.ts`,
  `server/src/libs/cron-heartbeat.ts` — pure/mixed helpers as described.
- `server/src/services/invoice-payment.service.ts`,
  `server/src/services/customer-statement.service.ts` — suspended-tenant 404 checks.
- `server/src/controllers/{email,subscription,upload,lowstock,notification}.controller.ts` —
  wrap existing cron work in `runCronWithHeartbeat`.
- `server/src/controllers/subscription.controller.ts` — webhook controller aggregator + capture;
  processors in `subscription.service.ts`, `invoice-payment.service.ts`,
  `chargeback.service.ts` return `WebhookProcessorResult` and map their existing outcomes:
  - Subscription activation: `activated` + `wasAlreadySucceeded` → `duplicate`, `activated` →
    `applied`; `noop` → `duplicate` if payment already succeeded else `ignored`;
    `renewal_mismatch` / `mismatch` / `customer_mismatch` → `mismatch`; unsupported event types →
    `ignored`.
  - Invoice payment: `applied` → `applied`; `skipped` → `duplicate`; `mismatch` → `mismatch`;
    `missing_invoice` → `ignored`; non-payment events → `ignored`.
  - Chargeback: applied state change → `applied`; already-recorded/duplicate dispute event →
    `duplicate`; unrelated event/reference → `ignored`; mismatch (amount/currency inconsistent) →
    `mismatch`.
  - All existing log lines, side effects, returns, and error propagation are preserved; the only
    addition is the structured return value.
- `server/src/routes/admin.routes.ts` — register all six routes with validation and shared guard
  chain; `server/src/libs/validations.ts` — new/updated Zod schemas with strict objects.
- `server/src/types/audit.ts` — new actions + platform group; `server/src/types/webhook.ts` — new
  outcome/result types; `server/src/types/auth.ts` — staff role constants/guard.

<!-- CONTINUE -->

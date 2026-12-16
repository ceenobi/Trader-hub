# Audit log - plan

Status: **Phase 1 built** (PR pending). Phases 2-4 not started.

## Decisions (confirmed by the owner, 2026-12-16)

- **Retention: 12 months**, fixed, enforced by a Mongo TTL index. Not
  configurable per tenant.
- **Who can read a tenant's log: owner and manager.** Staff see nothing, not even
  their own actions.
- **A platform "Admin" role is coming** - the Ownashop operator who oversees
  every store and performs general and specific actions on trader accounts. It
  ships after this log, and when it does, platform actions must be recorded with
  `actorRole: "admin" | "super_admin"` and `tenantId` pointing at the trader
  affected, so a trader's log shows "Ownashop support viewed your activity".
  The model already separates platform rows (`tenantId: null` for non-tenant
  actions) for exactly that.

## Goal

One append-only record of **who did what, from where, and when**, for:

1. **Tenant actions** a trader may need to explain: staff access changes, price and
   cost edits, invoice voids, refunds, settings and payout changes.
2. **Auth events** on an account: sign-in, failed sign-in, sign-out, password
   reset, email verification, 2FA on/off, session revocation.
3. **Platform access** by Ownashop staff: the existing admin endpoint that lists
   every user, and any future admin read of a tenant.

Non-goals: a SIEM, real-time alerting, per-field diffing of every document, or
logging request bodies. This is a product-and-accountability trail, not a wiretap.

## What exists today (not thrown away)

| Trail | Keep | Gap it leaves |
| --- | --- | --- |
| `LocationActivity` (stock, transfers, store settings, business profile) | yes, becomes the *stock* trail | not queryable with the rest; best-effort writes |
| `invoice.events[]` (issued, void, refund, dispute, actorId) | yes, stays with the invoice | actor never resolved to a name in the UI |
| `payment.recordedBy`, `refunds[]`, `dispute` | yes, stays with the payment | - |
| winston logs (invites, role changes) | no | ephemeral, not queryable, gone on redeploy |

The new log **does not replace** the per-document trails; it indexes the actions
that cross documents and the ones nothing records at all.

## Data model

`server/src/models/audit-log.model.ts`, collection `audit_logs`:

| Field | Type | Notes |
| --- | --- | --- |
| `tenantId` | ObjectId, nullable | null for pre-tenant auth events and platform events |
| `actorId` | ObjectId, nullable | the user who acted; null for `system` (cron, webhook) |
| `actorRole` | enum | `owner` / `manager` / `staff` / `admin` / `super_admin` / `system` |
| `action` | enum (below) | the primary filter |
| `targetType` / `targetId` | string / ObjectId? | e.g. `invoice` / its id |
| `summary` | string (<= 200) | human sentence: "Voided invoice INV-0004" |
| `metadata` | Mixed, small | e.g. `{ from: 250000, to: 300000 }`; **no** customer PII, no bodies, no tokens |
| `ip` | string? | `req.ip` (trust proxy is already 1 hop) |
| `userAgent` | string? (<= 300) | truncated |
| `createdAt` | Date | TTL index |

Indexes: `{tenantId, createdAt:-1}`, `{actorId, createdAt:-1}`,
`{action, createdAt:-1}`, TTL on `createdAt`.

Actions, grouped:

- **auth**: `signin`, `signin_failed`, `signout`, `password_reset_requested`,
  `password_reset`, `email_verified`, `two_factor_enabled`,
  `two_factor_disabled`, `session_revoked`
- **access**: `member_invited`, `invite_accepted`, `member_role_changed`,
  `member_removed`, `account_deleted`
- **catalogue**: `product_created`, `product_updated`, `product_archived`,
  `product_price_changed`, `product_cost_changed`, `customer_created`,
  `customer_updated`, `customer_deleted`
- **money**: `invoice_issued`, `invoice_voided`, `payment_recorded`,
  `payment_reversed`, `refund_recorded`
- **settings**: `store_created`, `store_archived`, `store_settings_changed`,
  `payout_account_changed`, `business_profile_changed`
- **platform**: `admin_users_listed`, `admin_tenant_audit_viewed`,
  `admin_role_changed`

## Recorder

`server/src/services/audit.service.ts`:

- `recordAudit(input)` - never throws, never blocks the caller. Failures log a
  warning, exactly like `logLocationActivity`. An audit write must not be able
  to fail a trader's sale.
- `listTenantAudit({ tenantId, action, actorId, from, to, page, limit })`.
- `listPlatformAudit(...)` for admin reads.

Two rules enforced in the helper, not at call sites:

1. **No secrets and no bulk PII.** The helper accepts only the fields above;
   `metadata` values are primitives, capped in count.
2. **A tenant id is required for tenant actions.** Platform events carry
   `tenantId: null` so a tenant deletion never destroys the record of an admin
   action.

## Auth capture

Better Auth 1.7.30 exposes `hooks: { after: createAuthMiddleware(...) }`; the
outcome is in `ctx.context.returned`, which is either the response or an
`APIError` (verified against the docs for this version). One hook switches on
`ctx.path`:

| Path | Logged |
| --- | --- |
| `/sign-in/email`, `/sign-in/social` | `signin`, or `signin_failed` when `returned` is an APIError |
| `/sign-out` | `signout` |
| `/forget-password`, `/reset-password` | reset requested / completed |
| `/verify-email` | `email_verified` |
| `/two-factor/enable`, `/disable` | 2FA on/off |
| `/revoke-session`, `/revoke-other-sessions` | `session_revoked` |

On success the user id comes from the returned payload; the tenant comes from the
`member` row (same lookup the session hook already does). Sessions already carry
`ipAddress` and `userAgent` in this SDK, so the hook reads the same request
headers rather than a second source.

**Failed sign-ins do not store the attempted email** - only IP, user agent and
"failed". Storing an address someone typed wrong, or someone else's, is a
liability with no operational payoff; the rate limiter already handles abuse.

## Admin access

There is no admin panel, but there is one real admin surface today:
`GET /v1/auth/users` (lists every user, `requireAdmin`). It gets logged.

To give support access a logged path, add `GET /v1/admin/audit?tenantId=`
(admin-only) that returns a tenant's audit slice **and records
`admin_tenant_audit_viewed`**. Direct database access cannot be logged by
application code; that stays an operational control documented in the runbook
(state who has DB access and require a note per access), not a code feature.

## API

- `GET /v1/audit` - tenant-scoped, owner and manager only. Filters: `action`,
  `actorId`, `from`, `to`, `page`, `limit` (page size <= 100). Sorted newest
  first.
- `GET /v1/admin/audit?tenantId=` - admin only, same shape, logs itself.

Response follows the existing `{ success, message, body }` shape; the body is
`{ items, total, page, limit }`.

## Client

New page `client/src/routes/dashboard/settings/audit.tsx` plus a nav entry,
visible to owner and manager only:

- Filters (action group, actor, date range) in the URL via `useSearchParams`.
- Paginated table built from `src/components/ui/data-table`, skeleton while
  loading, explicit empty state ("No activity in this range"), error state.
- Each row: summary, actor name + role, relative time, IP on expand.
- Copy follows `DESIGN.md`; 44px touch targets; the IP is secondary detail, not
  a column on mobile.

## Privacy and legal changes (required, not optional)

The DPA currently says, in §7, that there is **no per-tenant audit log**. That
becomes false the day this ships, so the same PR updates:

- `tasks/legal-drafts.md` §7: describe the log, its retention, and that it holds
  IP and user agent.
- `/privacy`: a section on audit data, purpose (security and dispute
  resolution), legal basis, retention, and that it is not used for profiling.
- Account export: include the tenant's audit rows.
- Account deletion: tenant audit rows go with the tenant, consistent with the
  existing "deletion is immediate and irreversible" promise. Platform events
  (`admin_*`, no tenant) are retained with the tenant id absent.

## Retention

One fixed window for everything: **12 months**, then Mongo's TTL index drops the
row. Fixed, not configurable, matching what the DPA already promises about
retention. Confirmed by the owner 2026-12-16.

## Phases (each its own PR, CI green, staging-verified)

1. **Core** - model, recorder, indexes, `GET /v1/audit`, validation, unit tests
   (helper never throws; tenant isolation). **Done:**
   - `server/src/types/audit.ts` (vocabulary, groups, retention constant)
   - `server/src/models/audit-log.model.ts` (collection `audit_logs`, 4 indexes
     incl. the TTL)
   - `server/src/libs/audit.ts` (filter builder, metadata sanitizer, truncation)
   - `server/src/services/audit.service.ts` (`recordAudit`, `recordRequestAudit`,
     `listTenantAudit`)
   - `GET /v1/audit`, owner + manager only, `limit` capped at 100
   - unit tests (`libs/audit.test.ts`) and an integration test
     (`tests/audit-log.integration.test.ts`: tenant isolation, actor resolution,
     inverted range, swallowed write failure)
   - account deletion now removes the tenant's rows; account export includes them
2. **Coverage** - auth hook + access/catalogue/money/settings call sites, with a
   test that a role change and a price change both produce exactly one row.
   **Done so far:**
   - auth events through Better Auth's `before`/`after` hooks
     (`config/auth-audit.ts`): signup, sign-in, failed sign-in, sign-out,
     password reset requested/completed, email verified, 2FA on/off, session
     revoked. A sign-in is only recorded when a new session exists, so a
     two-factor redirect is not mistaken for a completed login; a failed attempt
     stores IP and user agent but never the address that was typed.
   - team access: invite sent, invite accepted, role changed (with the previous
     role), member removed, account closed.
   - settings: location opened/archived/restored/settings changed, payout account
     saved or removed (never the account number), business profile changed.
   - verified by `tests/audit-auth.integration.test.ts` (drives the real Better
     Auth endpoints) and `tests/audit-team.integration.test.ts` (exactly one row
     per action).
   - catalogue: product created / edited / archived / permanently deleted /
     restored, with a price or cost edit recorded as `product_price_changed` /
     `product_cost_changed` instead of the generic action; customer created,
     updated, removed.
   - money: invoice issued and voided, payment recorded (cash/bank by a user,
     online via the webhook with `system` as the actor), refund recorded, and
     a lost chargeback (once, in the claim that flips the dispute, not in the
     per-invoice reversal loop).
   - actor ids are threaded from the controllers into the services that only
     knew a tenant (`product.service.ts`, `customer.service.ts`,
     `tenant.service.ts` payout account).
   - `tests/audit-catalogue.integration.test.ts`: a price edit, a cost-only
     edit and a name-only edit produce the specific, specific and generic
     actions in that order, every row naming the actor.
3. **Admin** - log `GET /v1/auth/users`, add `GET /v1/admin/audit`, log the read.
   **Done:** `GET /v1/admin/audit?tenantId=` (admin only, validated query) reads
   one trader's slice and writes `admin_tenant_audit_viewed` for itself.
4. **UI** - settings page, filters, empty/error states, mobile check.
   **Done:** Settings -> Activity log (`client/src/routes/dashboard/settings/audit.tsx`),
   owner + manager only (staff see a sentence, and no request is sent), filters
   (area, team member, date range) kept in the URL, table on desktop and cards on
   mobile, explicit loading/empty/error states.
5. **Docs and legal** - DPA, Privacy, export, runbook, `tasks/beta-readiness.md`.
   **Done:** `/privacy` lists the activity log, its contents and the 12-month
   retention; the DPA draft (`legal-drafts.md` §7) now describes the log
   instead of denying it, including the IP and user agent it holds, and states
   that direct database access is an operational control rather than something
   the product can evidence; the runbook has a support entry and an
   "is the log receiving rows" check.

## Risks

- **Write amplification.** Every edit gains one insert. The helper is fire-and-
  forget and small; if it becomes hot, batch later.
- **PII creep.** IP is personal data. Mitigation: 12-month TTL, disclosed, and no
  email addresses in failure rows.
- **False confidence.** An audit log that silently drops writes is worse than
  none. The runbook gets a "check the log is receiving rows" item for the daily
  review, and the recorder increments a counter we can see in `/health/ready`
  detail later.
- **Deletion conflict.** Deleting a tenant destroys their trail by design; the
  DPA must say so plainly rather than implying the trail survives.

## Open questions

Resolved 2026-12-16: retention is 12 months; owner and manager can read the log.
Remaining design question for Phase 2: whether the auth hook records the tenant
for a **failed** sign-in. Failure rows carry no email by design, and there is no
authenticated tenant yet, so they land with `tenantId: null` and are visible only
in platform reads - which is the safe default.

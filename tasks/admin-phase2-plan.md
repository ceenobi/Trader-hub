# Admin portal — Phase 2 build packet (business controls)

- **Status:** Implemented, verified, merged (PR #117, `c9eb6f9`) and deployed
  2026-12-26 — server typecheck and focused/full test coverage plus client
  lint/tests/build and a mocked browser smoke are green; live deployment checks
  recorded in `Progress.md`. Full server run locally had one Atlas
  collection-limit failure whose suite reran 5/5 pass; CI (including CodeQL)
  passed on the PR. Interactive super-admin mutation smoke passed locally
  (36/36) against `ojahub`; live production mutation smoke is blocked because
  the deployed API reads the empty `ownashop-prod` database, where the supplied
  staff account does not exist (see `Progress.md`).
- **Date:** 2026-12-26
- **Base:** `feat/admin-portal-phase1` (Phase 1 read-only portal + Phase 0 suspension services)
- **Scope source:** Phase 2 controls agreed in the product brief
- **Planner note:** No server/client source was modified; this packet is the only deliverable.

## Goal

Turn the read-only `/admin/businesses/:tenantId` view into a controlled support console by adding
four audited mutations, available to `super_admin` only:

1. **Suspend a business** — reuse `suspendTenantService`.
2. **Restore a business** — reuse `restoreTenantService`.
3. **Pause online payments** — add a dedicated service over the existing
   `Tenant.paymentsSuspendedAt` / `paymentsSuspendedReason` fields.
4. **Resume online payments** — add the matching service over the same fields.

Every mutation must be request-fresh-guarded, strict-Zod-validated, confirmation-protected,
idempotent (`changed: true | false`), leave one audit row per actual state transition with safe
metadata only, and keep full business suspension and online-payments pause as independent states.

## Non-goals

- No `admin` role mutations; staff `admin` remains read-only in Phase 2.
- No staff management, business creation/deletion, stock adjustments, AI toggle, webhook
  replay/retry, DSAR/export tooling, or subscription editing.
- No change to chargeback auto-pause rules, thresholds, or the `applyLossToTenant` transaction.
- No new `Tenant` fields, indexes, migrations, auth provider, or permission system.
- No change to bank transfer, public invoice/statement rendering, or public payment behavior.
- No provider API calls from admin routes/screens; responses use local MongoDB state only.
- No customer/owner PII, secrets, request reasons in responses, or raw bodies in audit rows.
- No new dependencies or general UI redesign.

## User-facing outcome

- On `/admin/businesses/:tenantId`, a new **Business controls** card appears with two independent
  blocks:
  - **Account access** — shows active/suspended state and, if suspended, when, why and by whom;
    action is **Suspend business** when not suspended, **Restore business** when suspended.
  - **Online payments** — shows accepting/paused state and, if paused, when and why; action is
    **Pause online payments** when not paused, **Resume online payments** when paused.
- Every action opens an accessible dialog that states the visible consequences, asks for a reason
  (required for suspend and pause; optional for restore and resume) and requires typing the exact
  confirmation phrase before the submit button can succeed.
- After success the dialog closes, the business query/overview/list/audit refresh, and a toast
  shows the server message. A repeated action succeeds as a no-op with a clear "already…/not…"
  message instead of looking like an error.
- Staff with role `admin` see the same state read-only with a note that only super admins can
  change business controls. The server enforces this even if the UI is bypassed.
- The business profile no longer hides online-payments pause details when the business is also
  suspended; both states are visible independently.
- Copy that called the whole portal "read-only" is updated so it matches the new capability.

## Acceptance criteria

1. **Authorization:** All four `POST /v1/admin/businesses/:tenantId/...` routes require a fresh
   staff guard (`noStore`, `strictLimiter`, `verifySession`, `requireAdminCapability`) followed by
   `requireSuperAdminCapability`. `super_admin` with enrolled 2FA and no `member` row succeeds;
   `admin` gets `403` with `ADMIN_SUPER_ADMIN_REQUIRED_MESSAGE` and
   `details.code = "ADMIN_SUPER_ADMIN_REQUIRED"`; unauthenticated gets `401`; non-staff, suspended
   staff, staff with a `member` row, or staff without 2FA are denied with the existing Phase 1
   responses. Denied/failed requests change no tenant state and write no audit row.
2. **Suspend:** Requires trimmed reason `1..300` and exact confirmation `SUSPEND`. Success sets
   `suspendedAt`, trimmed `suspendedReason`, and `suspendedBy = acting staff ObjectId`, revokes
   tenant sessions, blocks sign-in/app access and public invoice/statement pages, writes exactly
   one `business_suspended` audit row, and leaves `paymentsSuspendedAt` /
   `paymentsSuspendedReason` untouched. Repeating while already suspended returns `200` with
   `{ changed: false }` and `"Business was already suspended."`, does not overwrite the original
   reason, and writes no second audit row.
3. **Restore:** Requires exact confirmation `RESTORE`; optional trimmed reason `1..300`. Success
   clears only `suspendedAt`, `suspendedReason`, `suspendedBy`; members can sign in again and
   public pages resolve again; writes one `business_restored` audit row (`metadata` includes
   `reason` only when supplied); preserves any payments pause. Repeating when not suspended returns
   `200 { changed: false }` and `"Business was not suspended."` with no audit row.
4. **Pause online payments:** Requires trimmed reason `1..300` and exact confirmation `PAUSE`.
   Success sets only `paymentsSuspendedAt` and trimmed `paymentsSuspendedReason`; new online
   checkout attempts are rejected with the existing paused-payments message; the public invoice
   page still renders with bank transfer (`onlinePaymentEnabled: false`); business access and team
   sessions are unaffected; writes exactly one `business_payments_paused` audit row. Repeating
   while already paused returns `200 { changed: false }` and
   `"Online payments were already paused."` with no reason overwrite and no second audit row.
5. **Resume online payments:** Requires exact confirmation `RESUME`; optional trimmed reason
   `1..300`. Success clears only `paymentsSuspendedAt` and `paymentsSuspendedReason`; online
   checkout becomes eligible again subject to existing Paystack configuration; writes one
   `business_payments_resumed` audit row (`reason` metadata only when supplied); does not affect
   suspension. Repeating when not paused returns `200 { changed: false }` and
   `"Online payments were not paused."` with no audit row.
6. **State independence:** Suspension and payments pause can coexist. Restore never clears a
   payments pause; resume never clears a suspension. Derived standing remains
   `suspended` > `payments_paused` > `active`. UI and tests inspect the timestamps/flags
   independently, not only the derived `status`.
7. **Validation and safety:** Strict Zod schemas reject unknown keys, missing/blank/over-`300`
   reasons, wrong confirmation text, wrong types, and malformed `tenantId` with `400`; a valid
   ObjectId that matches no tenant returns `404 "Business not found."`. Every response is
   `Cache-Control: no-store`; mutation responses contain only `{ changed }`; audit metadata contains
   only safe primitives (`reason`, plus existing actor/IP/user-agent plumbing), never request
   bodies, owner/customer details, tokens or secrets.
8. **Client:** Business-detail controls are usable with keyboard and touch (44px targets, visible
   labels/focus, inline field errors, pending state), deep-linkable page still works, no new URL
   state is required for dialogs. On success, detail + all business-list filters + overview +
   audit queries are invalidated; `session` is not invalidated on success. Stale-role/auth errors
   show a toast and refresh/redirect appropriately.
9. **Tests and docs:** New server integration suite passes in CI with a replica-set MongoDB; new
   client helper/schema tests pass; server typecheck, client lint/tests/build pass; `Progress.md`,
   `DEPLOY.md`, and `.agents/memory/decisions.md` reflect the new capability and permission rule.

## Proposed approach

### Permission decision and rationale

**Decision:** all four Phase 2 mutations require `super_admin`; the `admin` role remains read-only.

- Full suspension blocks sign-in, revokes sessions, and hides public invoice/statement pages;
  online-payments pause stops checkout and affects revenue. Both are high-impact business controls
  that should not be available to every support account by default.
- Phase 1 already defined `super_admin` as the higher staff tier and `requireAdminCapability`
  accepts both roles for reads. Keeping read parity and reserving mutations for `super_admin` is
  the least-privilege next step and gives the existing role distinction real meaning.
- Making restore/resume symmetric with suspend/pause prevents an `admin` from undoing a
  `super_admin`'s block.
- Enforcement is server-side: keep the router-level guard chain
  `noStore, strictLimiter, verifySession, requireAdminCapability` unchanged. `requireAdminCapability`
  already reads the user and `member` row fresh from MongoDB and writes the fresh role into
  `req.session.role`; add `requireSuperAdminCapability` immediately after it per mutation route
  (before param/body validation) checking `req.session?.role === "super_admin"`.
  Client role gating is UX only, not security.
- If the product later wants `admin` to handle payment pauses, it is a one-line role-check change
  plus test/UI updates; do not loosen it silently in this phase.

### Server changes

1. **New payment-pause service** — `server/src/services/tenant-payments.service.ts`
   - `pauseTenantPaymentsService({ tenantId, reason, actor })` and
     `resumeTenantPaymentsService({ tenantId, actor, reason? })` returning the existing
     `SuspensionResult` shape (`{ success: true; changed: boolean } | { success: false; status: 400 | 404; message }`).
   - Validate reason the same way as suspension: trim; required for pause, optional for resume;
     if provided must be `1..300` chars; error `"Enter a reason of up to 300 characters."`.
   - Invalid/missing ObjectId returns `404 "Business not found."` when called directly.
   - Pause: load tenant; if `paymentsSuspendedAt` already set → `{ success: true, changed: false }`.
     Atomic claim with `findOneAndUpdate({ _id, paymentsSuspendedAt: null }, { $set: {
     paymentsSuspendedAt: new Date(), paymentsSuspendedReason: trimmed } }, { returnDocument: "after" })`;
     if not claimed (race) → `changed: false`; otherwise write one `business_payments_paused`
     audit row (`targetType: "tenant"`, `targetId: tenantId`, summary
     ``Paused online payments for ${tenant.name}``, metadata `{ reason: trimmed }`).
   - Resume: load tenant; if no `paymentsSuspendedAt` → `changed: false`. Filtered
     `updateOne({ _id, paymentsSuspendedAt: { $ne: null } }, { $unset: {
     paymentsSuspendedAt: 1, paymentsSuspendedReason: 1 } })`; only when `modifiedCount > 0`
     write one `business_payments_resumed` audit row (summary ``Resumed online payments for ${tenant.name}``,
     metadata `{ reason: trimmed }` only when a reason was supplied) and return `changed: true`.
   - Never touch `suspendedAt`, `suspendedReason`, `suspendedBy`; never revoke sessions.
2. **Reuse/extend suspension service** — `server/src/services/tenant-suspension.service.ts`
   - Keep return shape unchanged so existing service tests keep passing.
   - Extend `SuspensionActor` with optional `ip?: string` / `userAgent?: string` and forward them
     to `recordAudit` on suspend/restore.
   - Extend `restoreTenantService` with optional `reason?: string`; validate trimmed `1..300`
     when provided (same 400 message); include `metadata: { reason }` on `business_restored`
     only when supplied.
   - Harden restore against concurrent double-restore: replace unconditional `updateOne({ _id })`
     with a filtered update `{ _id, suspendedAt: { $ne: null } }` and only write the audit row /
     return `changed: true` when `modifiedCount > 0`; otherwise `changed: false`.
   - `suspendTenantService` already uses an atomic claim (`{ _id, suspendedAt: null }`) and
     records `business_suspended` with `{ reason }`; keep its no-op/no-audit behavior.
   - Optionally share the small reason-normalization check between services so the 400 message
     stays identical.
3. **New guard and messages**
   - `server/src/libs/auth-messages.ts`: add
     `ADMIN_SUPER_ADMIN_REQUIRED_MESSAGE = "Only a super admin can change a business's standing or online payments."`
     and `ADMIN_SUPER_ADMIN_REQUIRED_CODE = "ADMIN_SUPER_ADMIN_REQUIRED"`.
   - `server/src/middlewares/auth.middleware.ts`: add `requireSuperAdminCapability` that returns
     `sendErrorResponse(res, 403, ADMIN_SUPER_ADMIN_REQUIRED_MESSAGE, { code: ADMIN_SUPER_ADMIN_REQUIRED_CODE })`
     unless `req.session?.role === "super_admin"`. It relies on `requireAdminCapability`'s fresh DB
     read earlier in the same request; do not trust any older client state.
4. **Zod schemas** — `server/src/libs/validations.ts`
   - Shared helpers: required reason `z.string({ message: "Enter a reason of up to 300 characters." }).trim().min(1, ...).max(300, ...)`.
   - Four `z.strictObject` body schemas:
     - `adminSuspendBusinessSchema`: `{ reason: required, confirmation: literal-ish exact "SUSPEND" }`
     - `adminRestoreBusinessSchema`: `{ reason: optional (trimmed 1..300 if present), confirmation: "RESTORE" }`
     - `adminPausePaymentsSchema`: `{ reason: required, confirmation: "PAUSE" }`
     - `adminResumePaymentsSchema`: `{ reason: optional (trimmed 1..300 if present), confirmation: "RESUME" }`
   - Confirmation error message: `Type <PHRASE> to confirm.` (case-sensitive exact match, matching
     existing `DELETE` account confirmation style).
   - Reuse existing `adminTenantIdParamSchema` for `:tenantId`.
5. **Controllers and routes**
   - `server/src/controllers/admin.controller.ts`: add `adminSuspendBusinessController`,
     `adminRestoreBusinessController`, `adminPausePaymentsController`,
     `adminResumePaymentsController` as thin `tryCatchFn` handlers. Build actor once via helper:
     `{ actorId: req.session?.userId ?? null, actorRole: resolveActorRole(req), ip: clientIpFromRequest(req), userAgent: req.get("user-agent") ?? undefined }`.
     Call the service; on failure `sendErrorResponse(res, result.status, result.message)`; on
     success `sendSuccessResponse(res, 200, { success: true, message, body: { changed: result.changed } })`.
     Do **not** call `recordRequestAudit` in the controller — the services own the single
     transition audit row.
   - `server/src/routes/admin.routes.ts`: add four routes after the existing GET routes, each
     with `requireSuperAdminCapability, validateParams(adminTenantIdParamSchema), validateFormData(<schema>), <controller>`:
     - `POST /businesses/:tenantId/suspend`
     - `POST /businesses/:tenantId/restore`
     - `POST /businesses/:tenantId/payments/pause`
     - `POST /businesses/:tenantId/payments/resume`
     Keep the existing router-level `router.use(noStore, strictLimiter, verifySession, requireAdminCapability)`.
     Existing GET routes and `GET /v1/auth/users` are unchanged (still accessible to both staff roles).
6. **Audit vocabulary** — `server/src/types/audit.ts`
   - Add `business_payments_paused` and `business_payments_resumed` to `AUDIT_ACTIONS` and to
     `AUDIT_GROUPS.platform` (adjacent to `business_suspended` / `business_restored`).
   - `server/src/libs/audit.test.ts` enforces enum/group agreement; keep it passing.
   - No controller/audit change for chargeback auto-pause: it continues to set the same tenant
     fields inside its transaction; admin-initiated transitions add the new audited paths.
7. **Data model** — no schema changes. Existing fields used:
   - `Tenant.suspendedAt?: Date`, `suspendedReason?: string` (max 300), `suspendedBy?: ObjectId`.
   - `Tenant.paymentsSuspendedAt?: Date`, `paymentsSuspendedReason?: string` (max 300).
   - Payment-pause actor is recorded in the audit row (`actorId`, `actorRole`, `ip`, `userAgent`);
     do not add `paymentsSuspendedBy` in this phase (keeps scope tight; existing detail shape
     unchanged).
   - Note: chargeback auto-pause writes `paymentsSuspendedReason` as
     ``${lostInWindow} lost chargebacks in ${SUSPENSION_WINDOW_DAYS} days``. An admin pause while
     already paused is a no-op (preserves that reason). An admin resume clears fields; a later
     lost chargeback inside the 90-day window will re-pause under existing `shouldSuspendOnlinePayments`
     rules.

### Client UI flow and spec

- **New component** `client/src/features/admin/business-controls.tsx`:
  - `BusinessControlsCard({ business }: { business: AdminBusinessDetailBody["business"] })`;
    derives `isSuspended = Boolean(business.suspendedAt)` and
    `isPaymentsPaused = Boolean(business.paymentsSuspendedAt)` independently of `business.status`.
  - Read session via `useQuery(getSessionQuery())`; `canManage = canManageBusinessControls(session)`.
    For non-`super_admin`/loading sessions show state and a muted note:
    "Only a super admin can change business controls." Do not render enabled controls.
  - Card uses existing `AdminSectionCard` with two groups, each showing current status via
    existing `BusinessStandingBadge`/`FlagBadge` or clear status text plus timestamp/reason rows:
    - **Account access:** status + "Suspend business" (`variant="destructive"`) when not
      suspended, or "Restore business" (`variant="outline"`) when suspended.
    - **Online payments:** status + "Pause online payments" (`variant="destructive"`) when not
      paused, or "Resume online payments" (`variant="outline"`) when paused. When suspended,
      show that the business is also suspended but keep actions independent.
  - Actions open existing `Modal` (`client/src/components/ui/modal.tsx`) with an RHF +
    `zodResolver` form using client schemas from `client/src/lib/validations.ts` and existing
    `FormBox` fields (textarea for reason, text input for confirmation). Buttons `h-11 rounded-full`,
    labels visible above fields, inline field errors via `FormBox`, `autoComplete="off"` on the
    confirmation input, live character count for reason (`watch("reason")`, max 300), Cancel
    `variant="outline"` and submit button disabled while pending with `Loader2` spinner.
  - Dialog contract (exact copy is implementer-owned but must convey these facts):

| Action | Title | Consequences copy | Reason | Confirmation | Submit / pending | Server success / no-op messages |
| --- | --- | --- | --- | --- | --- | --- |
| Suspend | Suspend business? | Blocks every member from signing in or using the app, revokes active sessions, and hides public invoice and statement pages. Records are kept. Online-payments pause state is not changed. | Required | `SUSPEND` | Suspend business / Suspending… | Business suspended. / Business was already suspended. |
| Restore | Restore business? | Lets members sign in and use the app again and re-enables public invoice and statement pages. Online-payments pause state is not changed. | Optional | `RESTORE` | Restore business / Restoring… | Business restored. / Business was not suspended. |
| Pause payments | Pause online payments? | Stops new online checkout for this business's invoices. Bank transfer and public invoice/statement pages keep working, and the business can still sign in and trade. Suspension state is not changed. | Required | `PAUSE` | Pause online payments / Pausing… | Online payments paused. / Online payments were already paused. |
| Resume payments | Resume online payments? | Allows the business to accept online payments again where Paystack is configured. If the business is suspended, access remains blocked until restored. Bank transfer and suspension state are not changed. | Optional | `RESUME` | Resume online payments / Resuming… | Online payments resumed. / Online payments were not paused. |

  - On open: reset form to `{ reason: "", confirmation: "" }`; on success: `toast.success(response.message)`
    when `changed` is true, `toast.message(response.message)` (or `toast.info`) on a no-op, close
    and reset. On error: `toast.error(getErrorMessage(error, "Could not …"))`, keep dialog open;
    inline validation handles field issues.
  - Auth/stale-role error handling:
    - `401` or `ADMIN_2FA_REQUIRED`: invalidate/remove session and redirect using the same
      login/setup-2fa destination logic as `useAdminQueryGuard` (factor a small shared helper if
      clean, else mirror it in the component).
    - `403` with `ADMIN_SUPER_ADMIN_REQUIRED_CODE`: toast the server message and invalidate the
      `["session"]` query so the UI removes controls if the role changed.
- **Mutation hook** in `client/src/features/admin/api.ts`:
  - Config/path builder in `client/src/lib/admin-controls.ts` mapping:
    `suspend → /admin/businesses/:id/suspend`, `restore → /admin/businesses/:id/restore`,
    `pause → /admin/businesses/:id/payments/pause`, `resume → /admin/businesses/:id/payments/resume`.
  - `useAdminBusinessControl()` uses `useMutation`; `mutationFn` posts
    `{ reason?, confirmation }` (omit `reason` when optional and blank) via `api.post<AdminBusinessControlBody>(path, body)`.
  - On success invalidate:
    - `adminQueryKeys.business(tenantId)` (exact detail; refetch will also log a normal
      `admin_business_viewed` read audit row, expected),
    - prefix `["admin", "businesses"]` (all list filter/page variants),
    - `adminQueryKeys.overview`,
    - prefix `["admin", "audit"]`.
    Do not invalidate operations/webhooks; do not invalidate `["session"]` on success (the staff
    session is unaffected).
  - Add `isAdminSuperAdminRequiredError(error)` beside `isAdmin2faRequiredError`.
- **Business detail page** `client/src/routes/admin/business-detail.tsx`:
  - Render `<BusinessControlsCard business={business} />` after the header/stat blocks and before
    the profile grid.
  - Fix `StandingDetails` to render suspension details whenever `business.suspendedAt` exists and
    payments-pause details whenever `business.paymentsSuspendedAt` exists, independently (not an
    `if/else` on `status`). Keep existing active copy when neither is set.
  - Update footer copy to "Views and business-control changes are recorded in the admin audit
    trail." (remove "Read-only view").
- **Link/URL state:** no new URL state is needed; dialogs are local `useState` and filter state on
  list/audit pages stays URL-driven.
- **Copy cleanup:** `client/src/routes/index.tsx` admin SEO description remove "Read-only";
  `client/src/routes/admin/layout.tsx` sidebar banner use "Support access is audited. Every view
  and change is logged."; `client/src/routes/admin/login.tsx` brand copy replace read-only wording
  with audited visibility + super-admin guarded business controls.
- **Design tokens:** follow `DESIGN.md` — existing `AdminSectionCard`, `Modal`, `Button`, `FormBox`,
  `Badge` primitives; 44px pill buttons (`h-11 rounded-full`), visible labels, existing semantic
  status tokens (`status-out`/`status-low`) for warning/consequence callouts, mobile-first wrapping,
  focus-visible rings preserved, `sonner` toasts. No new design tokens/components.

### Step-by-step build order

1. **Write the first failing integration test:** create
   `server/src/tests/admin-controls.integration.test.ts` with the super-admin suspend happy path
   (expects `200`, `body.changed === true`, and one `business_suspended` audit row), add the file to
   the explicit `test` script in `server/package.json`, and run the focused test before routes
   exist — it should fail with `404`/missing contract.
2. **Server vocabulary/guard/schemas/services/controllers/routes:** update `types/audit.ts`,
   `libs/auth-messages.ts`, `middlewares/auth.middleware.ts`, `libs/validations.ts`,
   `services/tenant-suspension.service.ts`, add `services/tenant-payments.service.ts`, update
   `controllers/admin.controller.ts` and `routes/admin.routes.ts`. Re-run the focused test until
   green.
3. **Expand server integration coverage:** add the full permission/validation/transition/no-op/
   independence/public-behavior/audit matrix below, run the whole new suite and existing admin,
   chargeback, and invoice-payment suites. Update the stale "no admin mutations" comment in
   `admin-access.integration.test.ts` while keeping its still-valid 404 assertions for unrouted
   methods/paths.
4. **Client contracts/helpers first (test-first):** add `client/src/types.d.ts` types, add client
   schemas in `client/src/lib/validations.ts`, add `client/src/lib/admin-controls.ts` and
   `client/src/lib/admin-controls.test.ts`; run the focused Vitest file first (fails before helper
   exists), implement until green.
5. **Client feature UI:** add `useAdminBusinessControl` + error helper in
   `features/admin/api.ts`, add `features/admin/business-controls.tsx`, wire it into
   `routes/admin/business-detail.tsx`, fix `StandingDetails`, and update copy in `routes/index.tsx`,
   `routes/admin/layout.tsx`, `routes/admin/login.tsx`. Run client lint, tests, build.
6. **Manual smoke + docs:** run the browser smoke checklist, update `Progress.md`, `DEPLOY.md`, and
   add the durable entry to `.agents/memory/decisions.md`, then run the full verification commands.

## Files likely to change (with reason)

| File | Reason |
| --- | --- |
| `server/src/types/audit.ts` | Add `business_payments_paused` / `business_payments_resumed` actions to `AUDIT_ACTIONS` and `AUDIT_GROUPS.platform`. |
| `server/src/libs/auth-messages.ts` | Add `ADMIN_SUPER_ADMIN_REQUIRED_MESSAGE` and `ADMIN_SUPER_ADMIN_REQUIRED_CODE`. |
| `server/src/middlewares/auth.middleware.ts` | Add `requireSuperAdminCapability` after the existing fresh admin guard. |
| `server/src/libs/validations.ts` | Add four strict mutation body schemas + shared reason/confirmation helpers; reuse `adminTenantIdParamSchema`. |
| `server/src/services/tenant-suspension.service.ts` | Optional ip/userAgent on actor, optional restore reason in audit metadata, filtered atomic restore update; keep result shape. |
| `server/src/services/tenant-payments.service.ts` (new) | Dedicated pause/resume services over existing tenant payment-pause fields + audit rows. |
| `server/src/controllers/admin.controller.ts` | Four thin mutation controllers + request actor helper; single audit row owned by services. |
| `server/src/routes/admin.routes.ts` | Register four `POST` routes with `requireSuperAdminCapability`, param/body validation, controllers. |
| `server/src/tests/admin-controls.integration.test.ts` (new) | End-to-end contract: access, validation, transitions, no-ops, independence, audit safety, public behavior. |
| `server/src/tests/admin-access.integration.test.ts` | Update stale read-only/no-mutation comment only; keep existing Phase 0/1 assertions (existing `deepEqual` service results remain valid). |
| `server/package.json` | Add `src/tests/admin-controls.integration.test.ts` to the explicit `test` script (otherwise CI never runs it). |
| `server/src/libs/audit.test.ts` | No logic change expected; verify it still enforces action/group agreement after additions. |
| `client/src/types.d.ts` | Add `AdminBusinessControlAction`, request/body/response types mirroring the server. |
| `client/src/lib/validations.ts` | Add four client form schemas mirroring server reason/confirmation rules (optional reason may start blank client-side and is omitted on send). |
| `client/src/lib/admin-controls.ts` (new) | Action config (paths, labels, confirmation phrases, consequence copy), `canManageBusinessControls`, request-body builder. |
| `client/src/lib/admin-controls.test.ts` (new) | Vitest coverage for role gate, confirmation/reason schemas, blank optional reason omission, unknown-key rejection. |
| `client/src/features/admin/api.ts` | Add `useAdminBusinessControl`, targeted query invalidation, `isAdminSuperAdminRequiredError`. |
| `client/src/features/admin/business-controls.tsx` (new) | Controls card, role gating, accessible dialogs/forms, toasts, auth-error handling. |
| `client/src/routes/admin/business-detail.tsx` | Render controls card, show suspension and payments-pause details independently, update read-only footer copy. |
| `client/src/routes/index.tsx` | Update admin route SEO description that still says "Read-only". |
| `client/src/routes/admin/layout.tsx` | Update sidebar read-only support banner copy. |
| `client/src/routes/admin/login.tsx` | Update brand panel copy that says changes are not available. |
| `Progress.md` | Add Phase 2 implementation summary, tests/verification counts, and refresh deferred list. |
| `DEPLOY.md` | Update section 6 `/admin` wording (no longer read-only) and note `super_admin` control permission. |
| `.agents/memory/decisions.md` | Record the Phase 2 permission decision, independence rule, contract, and consequences. |

## Contracts touched (API, types, schema, permissions)

### Permission matrix

| Capability | unauthenticated | trader / tenant member | staff `admin` (2FA on) | staff `super_admin` (2FA on) | staff without 2FA / suspended / any `member` row |
| --- | --- | --- | --- | --- | --- |
| Existing `GET /v1/admin/*` reads | `401` | `403` `ADMIN_ACCESS_DENIED_MESSAGE` | `200` | `200` | `403` (`ADMIN_2FA_REQUIRED` code where applicable) / `ADMIN_ACCESS_DENIED_MESSAGE` |
| Suspend / restore business | `401` | `403` `ADMIN_ACCESS_DENIED_MESSAGE` | `403` `ADMIN_SUPER_ADMIN_REQUIRED_MESSAGE` + `details.code = "ADMIN_SUPER_ADMIN_REQUIRED"` | `200` (needs fresh guard + validation) | existing 2FA/access-denied denials |
| Pause / resume online payments | `401` | `403` `ADMIN_ACCESS_DENIED_MESSAGE` | `403` `ADMIN_SUPER_ADMIN_REQUIRED_MESSAGE` + code | `200` (needs fresh guard + validation) | existing 2FA/access-denied denials |

All admin routes keep `noStore`, `strictLimiter` (shared 20 requests / 15 minutes budget), and
`verifySession`; no `cacheMiddleware`. Guard order on mutation routes:
router-level `noStore, strictLimiter, verifySession, requireAdminCapability` →
`requireSuperAdminCapability` → `validateParams(adminTenantIdParamSchema)` →
`validateFormData(<action schema>)` → controller. Role denial happens before validation; no state
or audit changes on denial.

### Endpoints

| Method & path | Request body | Success `200` response | No-op behavior |
| --- | --- | --- | --- |
| `POST /v1/admin/businesses/:tenantId/suspend` | `{ "reason": string (trimmed 1..300), "confirmation": "SUSPEND" }` | `{ success: true, message: "Business suspended.", body: { changed: true } }` | Already suspended: `message: "Business was already suspended."`, `body: { changed: false }`, no audit row, original reason/by preserved. |
| `POST /v1/admin/businesses/:tenantId/restore` | `{ "reason"?: string (trimmed 1..300), "confirmation": "RESTORE" }` | `{ success: true, message: "Business restored.", body: { changed: true } }` | Not suspended: `message: "Business was not suspended."`, `body: { changed: false }`, no audit row; payments pause fields untouched either way. |
| `POST /v1/admin/businesses/:tenantId/payments/pause` | `{ "reason": string (trimmed 1..300), "confirmation": "PAUSE" }` | `{ success: true, message: "Online payments paused.", body: { changed: true } }` | Already paused: `message: "Online payments were already paused."`, `body: { changed: false }`, no audit row, original reason preserved. |
| `POST /v1/admin/businesses/:tenantId/payments/resume` | `{ "reason"?: string (trimmed 1..300), "confirmation": "RESUME" }` | `{ success: true, message: "Online payments resumed.", body: { changed: true } }` | Not paused: `message: "Online payments were not paused."`, `body: { changed: false }`, no audit row; suspension untouched either way. |

- All request schemas are `z.strictObject`; unknown keys reject with `400`. Bodies must be JSON
  objects; missing/blank/wrong-type/over-long/wrong-confirmation fields reject with `400`.
- Body booleans/strings are not coerced. Confirmation is exact case-sensitive.
- Responses keep `Cache-Control: no-store`; mutation bodies expose only `changed` and never echo
  owner/customer data, reason text, or session details.
- No `recordRequestAudit` row for mutations beyond the service transition audit row. Validation
  failures and role denials write no audit rows. No-op repeats write no audit rows.

### Errors and status codes

| Status | Condition | Body / message |
| --- | --- | --- |
| `200` | Transition applied or idempotent no-op | `{ success: true, message, body: { changed } }` as above |
| `400` | Malformed `tenantId` param, unknown body key, missing/invalid confirmation, missing/blank/over-300 reason | Existing `validateParams`/`validateFormData` validation envelope: `{ success: false, message: "Validation error", details: ... }`; reason message `"Enter a reason of up to 300 characters."`; confirmation message `"Type <PHRASE> to confirm."` |
| `401` | No valid session | Existing session denial (`Access denied. Please log in.`) |
| `403` | Non-staff, suspended staff, staff with `member` row, missing 2FA | Existing `ADMIN_ACCESS_DENIED_MESSAGE` / `ADMIN_2FA_REQUIRED_MESSAGE` with `details.code = "ADMIN_2FA_REQUIRED"` |
| `403` | Authenticated `admin` calling a mutation | `{ success: false, message: "Only a super admin can change a business's standing or online payments.", details: { code: "ADMIN_SUPER_ADMIN_REQUIRED" } }` |
| `404` | Valid ObjectId not matching any tenant | `{ success: false, message: "Business not found." }` |
| `429` | `strictLimiter` exceeded | Existing `{ success: false, message: "Too many attempts. Please try again later." }` |
| `500` | Unexpected error | Existing error middleware through `tryCatchFn`; no secrets/stack/PII in response |

### Audit action contract

All rows: `tenantId = tenantId`, `targetType = "tenant"`, `targetId = tenantId`, `actorId = staff
userId`, `actorRole = "super_admin"`, `ip`/`userAgent` from request when available.

| Action | When written | Summary | Metadata |
| --- | --- | --- | --- |
| `business_suspended` (existing) | Suspend transition only | ``Suspended ${tenant.name}`` | `{ reason: trimmed }` |
| `business_restored` (existing) | Restore transition only | ``Restored ${tenant.name}`` | `{ reason: trimmed }` only when reason supplied; otherwise omitted |
| `business_payments_paused` (new) | Pause transition only | ``Paused online payments for ${tenant.name}`` | `{ reason: trimmed }` |
| `business_payments_resumed` (new) | Resume transition only | ``Resumed online payments for ${tenant.name}`` | `{ reason: trimmed }` only when reason supplied; otherwise omitted |

- Metadata passes through `sanitizeMetadata` (primitives only; existing 200-character per-string
  cap). Tenant `suspendedReason` / `paymentsSuspendedReason` store the full trimmed reason up to
  300 characters; a 201–300 character reason is intentionally truncated in audit metadata.
- No request bodies, passwords, tokens, owner/customer emails/phones, or provider data in
  responses or audit rows. Staff-entered reasons are staff free text; dialog copy should remind
  staff not to include customer secrets/PII.

### Type/schema changes

- Server Zod schemas added as listed above; no changes to existing read query/response types.
- `Tenant` model/schema unchanged; no migration/index change.
- Client `client/src/types.d.ts` additions mirror the server:
  `AdminBusinessControlAction = "suspend" | "restore" | "pause" | "resume"`,
  `AdminBusinessControlRequest = { reason?: string; confirmation: string }`,
  `AdminBusinessControlBody = { changed: boolean }`,
  `AdminBusinessControlResponse = ApiSuccessResponse<AdminBusinessControlBody>`.
- Client schemas in `client/src/lib/validations.ts` keep reason max 300, required vs optional
  distinction, exact confirmation phrases, and strict unknown-key behavior; optional blank reason
  is omitted by the request builder so the server never receives `reason: ""`.

## Test plan (first failing test where it applies)

### First failing test (test-first)

- **Server:** create `server/src/tests/admin-controls.integration.test.ts` and add it to
  `server/package.json` `test` script. First test: super-admin (enrolled 2FA, no member row)
  `POST /v1/admin/businesses/:tenantId/suspend` with `{ reason: "Fraud review", confirmation:
  "SUSPEND" }` returns `200`, `body.changed === true`, and one `business_suspended` audit row.
  Run before routes exist → fails (`404`); implement server changes until green.
- **Client:** add `client/src/lib/admin-controls.test.ts` first (role gate + schema/body helper
  expectations); run `cd client && npx vitest run src/lib/admin-controls.test.ts` before helpers
  exist → fails; implement helpers/schemas until green.

### Server integration coverage (`admin-controls.integration.test.ts`)

Use `connectTestDb`, `withServer`, `createTestActor`, `createTestStaffActor` (and existing
`invoiceModel`/public-page helpers) against real MongoDB. Cover:

1. **Access matrix for all four routes:** anonymous `401`; trader `403`; `admin` (2FA enrolled)
   `403` with `ADMIN_SUPER_ADMIN_REQUIRED_MESSAGE` and code; `super_admin` without 2FA `403`
   `ADMIN_2FA_REQUIRED`; suspended super_admin/member-row staff denied; confirm no tenant state,
   session revocation, or audit row on any denial. Also verify `no-store` header.
2. **Validation:** strict body rejects unknown keys; missing/blank/whitespace/301-char reason
   `400`; missing/wrong/lowercase confirmation `400`; malformed `:tenantId` `400`; valid unknown
   ObjectId `404 "Business not found."`; optional reason omitted allowed for restore/resume, empty
   string sent explicitly rejected; failures write no state/audit.
3. **Suspend/restore lifecycle:** suspend sets `suspendedAt`, trimmed `suspendedReason`,
   `suspendedBy`; revokes owner/member sessions and blocks login/public invoice page (existing
   behavior); writes exactly one `business_suspended` audit row with `actorRole: "super_admin"`,
   metadata `{ reason }`, target tenant, and request IP/user-agent when available; repeat returns
   `200 { changed: false }`, message, no extra audit and preserves original reason; restore clears
   only suspension fields, restores sign-in/public page, writes `business_restored` (with optional
   reason metadata only when sent), repeat is no-op/no audit.
4. **Pause/resume lifecycle:** pause sets only `paymentsSuspendedAt`/trimmed
   `paymentsSuspendedReason`, writes one `business_payments_paused` row; existing online invoice
   payment attempt is blocked with the existing paused message; public invoice page still renders
   (`onlinePaymentEnabled: false`, bank transfer available); login/app access works; repeat no-op
   preserves reason/no audit. Resume clears only payment fields, writes
   `business_payments_resumed`, allows payment eligibility again, leaves suspension untouched,
   repeat no-op/no audit. Direct-service invalid/missing cases mirror HTTP validation.
5. **Independence and standing:** start with payments paused, suspend → suspension added, pause
   fields untouched; restore → only suspension cleared, still payments paused; resume → active;
   suspend while paused and resume while suspended both work independently; derived status
   precedence (`suspended > payments_paused > active`). Also assert admin detail/list endpoints
   report both flags and new status after mutations.
6. **Audit visibility/safety:** new actions appear in platform audit list filter (`group=platform`
   / action filter) and tenant audit; mutation response JSON contains no owner email/phone,
   password/token, or reason echo; audit metadata only contains safe primitives and respects the
   existing 200-char metadata truncation for long reasons while tenant reason stores up to 300.
   `admin-access`/`admin-portal` existing read-audit behavior remains unchanged.
7. **Chargeback interaction regression:** existing `chargeback.integration.test.ts` still passes
   (auto-pause fields/reason unchanged; admin pause while auto-paused is a no-op and does not
   overwrite reason).

### Client unit tests (`admin-controls.test.ts` and `validations`)

- `canManageBusinessControls`: true only for `super_admin` staff session (no `tenantId`);
  false for `admin`, tenant-member `super_admin`, null/undefined.
- Action config paths and exact uppercase confirmation phrases (`SUSPEND`, `RESTORE`, `PAUSE`,
  `RESUME`) match server contract; request builder omits blank optional reason and trims sent
  reasons.
- Client schemas: accept valid required/optional forms; trim reasons; reject blank required
  reason, >300 chars, wrong/lowercase confirmation, unknown keys; server-mirrored messages.
- Error helper recognizes `ADMIN_SUPER_ADMIN_REQUIRED` / `ADMIN_2FA_REQUIRED` codes/status.

### Regression suites

- `server/src/tests/admin-access.integration.test.ts`, `admin-portal.integration.test.ts`,
  `admin-grant.integration.test.ts`, `chargeback.integration.test.ts`,
  `invoice-payment.integration.test.ts`, `customer-statement.integration.test.ts`, and
  `server/src/libs/audit.test.ts` must stay green.
- Client `npm run lint`, `npm test`, `npm run build` must stay green; existing admin guard/filter
  tests unchanged.

### Manual browser smoke (after implementation)

Run server + client locally with one `super_admin` and one `admin` staff account (2FA enrolled).
On `/admin/businesses/:tenantId`: verify both states render independently; each action opens a
labelled dialog with consequences, required/optional reason, exact phrase validation, pending
state, success/no-op toasts, and immediate detail/list/overview/audit refresh; verify the other
state is preserved; verify `admin` sees read-only state/note and cannot call the API; check mobile
width wrapping, 44px targets, keyboard focus order, Escape/Cancel behavior, and `/admin` still
has `noindex`.

## Verification commands

Run from the repo root unless noted. Initial environment prerequisites: server tests need
`TEST_MONGO_URI` pointing at a **replica-set** MongoDB (integration tests skip without it) plus the
usual dummy `.env` keys (see `.github/workflows/ci.yml`).

```bash
# Server typecheck
cd server && npx tsc --noEmit -p src/tsconfig.json

# Server tests (run serially like CI; requires replica-set TEST_MONGO_URI)
cd server && npm test -- --test-concurrency=1

# Focused new server suite (during development; same env prerequisite)
cd server && npx tsx --test --test-force-exit src/tests/admin-controls.integration.test.ts

# Client lint
cd client && npm run lint

# Client unit tests
cd client && npm test

# Client focused helper/schema tests
cd client && npx vitest run src/lib/admin-controls.test.ts

# Client production build
cd client && npm run build
```

Acceptance requires all commands green, with the new integration suite actually executed (not
skipped) and CI's `Server (typecheck + tests)` and `Client (lint + build)` jobs passing.

## Risks

- **Role policy risk:** restricting all four controls to `super_admin` could slow support if the
  product expects `admin` to pause payments. Default is deliberately stricter; confirm via open
  question before release if operational ownership differs.
- **State overlap/UI confusion:** `businessStanding` reports `suspended` over `payments_paused`.
  If UI logic keys off `status` alone, a payments pause discovered while suspended becomes
  invisible; both the controls card and profile details must use `suspendedAt` /
  `paymentsSuspendedAt` flags directly.
- **Concurrency/idempotency:** duplicate clicks or concurrent staff actions must not write double
  audit rows or overwrite reasons. Suspend uses existing atomic claim; harden restore and new
  pause/resume with filtered updates and `modifiedCount`/claim checks. Tests should include a
  no-op repeat and, where practical, concurrent calls.
- **Chargeback interaction:** `paymentsSuspendedAt` is shared with chargeback auto-pause. Admin
  resume clears the pause even if losses remain in the 90-day window; the next lost chargeback can
  re-pause. Admin pause when already paused does not overwrite the chargeback reason. This is
  documented behavior, not a new policy mechanism.
- **Audit truncation expectation:** tenant reason fields hold up to 300 chars, but
  `sanitizeMetadata` truncates metadata strings to 200. Tests and reviewers should expect the
  ellipsis-truncated audit value for long reasons.
- **Reason free text:** staff may type customer PII/secrets into a reason; fields are admin-only
  and audit-only, but dialog copy should remind staff not to include sensitive data, and validation
  should only trim/limit length (no request-body dumps).
- **Audit volume:** each mutation transition writes one audit row, and invalidating detail causes
  a normal `admin_business_viewed` read audit row; tests checking counts must distinguish read vs
  transition rows.
- **Shared limiter:** all admin routes share `strictLimiter` (20 requests/15 min); heavy smoke or
  tests can hit `429`. Do not bypass the limiter for production; tests should reuse actors or
  account for limits as existing suites do.
- **Stale client role:** client `session` has 60s staleTime; if a super_admin is demoted
  mid-session the server returns `403 ADMIN_SUPER_ADMIN_REQUIRED`; mutation error handling must
  invalidate `["session"]` and show the toast.
- **Test registration:** `server/package.json` lists test files explicitly; forgetting to add the
  new suite means CI silently omits it.
- **Stale copy/docs:** several places still say "read-only" or "changes not available"
  (`layout.tsx`, `login.tsx`, `routes/index.tsx`, `business-detail.tsx`, `Progress.md`,
  `DEPLOY.md`); update all to avoid contradicting shipped controls.
- **Suspension side effects are intentional and existing:** revoking sessions and making public
  pages 404 immediately is disruptive; confirmation copy and super-admin gate must make that
  consequence explicit.

## Assumptions

- All four Phase 2 mutations are `super_admin`-only; both staff roles retain read access.
- Suspend and pause require a reason; restore and resume accept an optional reason. Confirmation
  phrases are exact uppercase words on the wire and in the UI.
- Service return shapes stay `{ success: true; changed: boolean } | { success: false; status; message }`
  to preserve existing service tests; HTTP body adds only `{ changed }`.
- No schema/migration for `paymentsSuspendedBy`; actor attribution lives in the audit row.
- Existing chargeback pause logic is out of scope and unchanged; manual admin resume is allowed
  with reason/audit and future lost chargebacks can re-pause.
- Existing `strictLimiter`, `noStore`, response envelope, audit sanitization, and Phase 1 guard
  behavior remain as documented; no provider calls are added.
- `tasks/admin-portal-plan.md` remains historical Phase 0/1 evidence; this packet supersedes its
  read-only Phase 2 deferral for these four controls only.

## Decisions (confirmed 2026-12-26)

1. **super-admin-only mutations** — `admin` stays read-only for all four controls.
2. **Manual resume of chargeback-driven pause** — allowed with reason/audit; a later lost
   chargeback inside the 90-day window re-pauses under existing rules.
3. **Optional reason on restore/resume** — required for suspend/pause, optional for restore/resume.
4. **Payment-pause actor** — audit trail only; no `paymentsSuspendedBy` tenant field in Phase 2.

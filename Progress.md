# Ownashop Progress

Updated: 2027-01-01

Ownashop is a business platform for wholesale traders. The product requirements are
described in [PRD.md](./PRD.md).

## Implemented

### Server

- Express 5 API with request logging, centralized error handling, JSON and form
  parsing, CORS allowlisting, Helmet, compression, and `/health`.
- MongoDB connection configuration, retry handling, and graceful shutdown.
- MongoDB-backed sessions with secure cookie settings.
- Session-based authentication and Zod-validated endpoints under `/v1/auth`:
  registration, login, account verification, OTP resend, password recovery and
  reset, current-user lookup, admin user listing, and logout.
- Login failure tracking and temporary lockout; password reset tokens are
  hashed and expire after 15 minutes.
- Security hardening: bcrypt cost 12 with transparent rehash-on-login, session
  revocation after password reset or account deletion, MongoDB-backed shared
  rate limits, generic registration/OTP/verification/lockout responses, and
  account export/deletion at `/v1/auth/account*`. The `/cron-email` schedule also
  runs a 30-day retention sweep for unverified accounts, expired invitations, and
  failed email records; see `PRIVACY.md`.
- Email queue model and service, immediate delivery attempts, and a
  `CRON_SECRET`-protected retry endpoint at `/cron-email`. A second protected
  endpoint, `/cron-subscriptions`, sweeps stale trials and expired paid periods;
  subscription reads also expire stale records lazily.
- Cloudinary upload/delete endpoints require a signed-in, email-verified tenant
  member. `POST /v1/upload` takes a `draftId` and up to five JPEG/PNG/WebP images;
  the folder and public IDs are derived from the tenant, and deletion only accepts
  assets in that tenant's folder. Password-reset emails link eligible staff
  accounts to the admin portal's `/admin/reset-password` route and everyone
  else to the trader `/reset-password` route; both reset forms return to their
  login page after a successful reset.
- Redis-backed cache utilities (Upstash) and GET-response cache middleware,
  applied to the store and product list routes with generation-based
  invalidation.
- User and email-queue models.
- Store profile model and `POST /v1/stores` endpoint. A store is linked to its
  owner with a non-unique owner index, so one user can create multiple stores.
  Store creation requires a signed-in, email-verified account. Server and client
  validate business name, category, address, location type, location, and
  landmark.
- Products store up to five images as ordered `{ url, publicId, position, srcSet?, thumbnailUrl? }`
  records. `url`, `srcSet`, and `thumbnailUrl` are optimized Cloudinary delivery URLs with
  `f_auto/q_auto`; the list uses the 112px thumbnail and the detail hero uses responsive widths.
  Existing images can be backfilled with `npm run migrate:product-images` (idempotent, with a
  `--dry-run` option). Images are uploaded in parallel through `/v1/upload` before product
  creation; the create endpoint accepts only image references, rejects
  cross-tenant or already-claimed assets, and removes uploads if the database
  write fails. A `CRON_SECRET`-protected `/cron-uploads` sweep deletes unclaimed
  assets older than 24 hours.
- Product creation collects a free-text category, retail/semi-wholesale/bulk-importer
  prices, optional global quantity breaks, and opening stock at each tenant location.
  Prices are stored as integer kobo with `currency: "NGN"`; missing buyer-profile
  prices fall back to retail. `unitPriceKobo` and `quantityInStock` remain as legacy
  retail/total summaries for existing consumers.
- `GET /v1/products` is a validated, paginated list with search (name/category),
  category/selling-unit/store/price filters, stock-status filtering, and sorting.
  Each store has a `lowStockThreshold` (default 10) used to classify every location as
  out/low/healthy; the response includes the rolled-up product status and a stock summary
  computed over all filter matches while the page is streamed.
- `GET /v1/products/:productId` returns a single tenant-scoped product with the same computed
  stock health plus `updatedAt`. The client exposes `useProduct`/`getProductQuery` alongside
  the list hooks in `features/products/api.ts`.
- `PATCH /v1/products/:productId` is a validated partial update for product details, prices,
  price breaks, per-location stock, and images. Stock edits require every tenant location;
  image edits claim new assets and delete the ones removed from the product.
- Products can define option axes (up to 3, 10 values each) and up to 50 variants. Each variant
  owns prices, quantity breaks, per-store stock, and images; product-level price/stock fields are
  derived summaries so list/search/stock-health behavior still works. Variant-less products read
  back as one implicit Default variant; no migration was needed.
- Stock rows are labeled `new` or `damaged` per location. Damaged units are tracked in a separate
  `damagedQuantity` summary and excluded from sellable `quantityInStock` and low/out stock health;
  read responses collapse stock to one row per store with both quantities and a status based on new
  units only. Existing rows without a condition are treated as new. The detail page surfaces these
  fields in the stock header/rows and in a Variants summary section. The product form edits new and
  damaged quantities separately for each location/variant and submits both conditions.
- Products can be soft-archived or permanently purged with their images. Stock transfers run through
  requested → on the way → received (or cancelled before dispatch), with stock deducted at send and
  added at receipt, and `/dashboard/transfers` replaces the placeholder Move stock UI. Each
  transfer gets a `TRF-####` reference, an event timeline with actor and notes, a manual ETA, and
  optional courier details at dispatch. Receipt records arrived/damaged/missing counts: damaged
  units credit the destination's damaged stock and missing units stay on the transfer record.
  The transfer detail page is `/dashboard/transfers/:transferId`; the list filters by status in
  the URL. Archived products can be listed with `?archived=true` and restored with
  `POST /v1/products/:productId/restore`.
- Product/transfer writes require an active subscription; reads stay open. Threshold-based
  low-stock emails are queued once per product per day by `/cron-low-stock`; per-product reorder
  points override the store threshold, and velocity-based forecasting still needs sales data.
- Customers are tenant-scoped records (name, phone, email, pricing profile, optional credit
  limit) with soft deletion blocked while they owe money. Invoices are issued to a customer from
  a location: prices resolve from the customer profile and quantity breaks, negotiated prices
  are audited, stock is deducted once at issue, an optional previous balance can be carried, and
  credit limits block (owners can override with a reason). Invoices have a derived public link
  (only its hash is stored), can take cash/manual payments or Paystack checkout, allocate
  payments to the oldest open bills first, and restore stock when voided. The public no-login
  bill page is served by the API at `/pay/:token`.
- Upstash Workflow (QStash) runs the durable sequences: trial reminder/closure, payment-failure
  dunning, and invoice reminders. The existing email queue remains the delivery path; each
  workflow step re-reads the database so a payment wins over a queued email.
- Payments have a read API: a paginated, searchable list with a tenant-wide summary (today,
  month, total, pending, failed), a detail endpoint with receipt actions, and a streamed PDF
  receipt. `/dashboard/payments` renders the metric cards, filters, and responsive table, and
  `/dashboard/payments/:paymentId` shows the full payment with copy-link, WhatsApp share, and
  PDF download.
- Refunds and chargebacks are recorded on the payment, never moved by Ownashop. A trader records
  a refund they already sent (bank transfer, cash, or Paystack), which reopens the invoice it had
  paid and shows `Refunded` / `Net received` on the receipt. Paystack dispute webhooks
  (`charge.dispute.*`) are signed-verified, stored on the payment, and on a lost dispute reverse
  the payment and reopen the invoice. Two lost disputes in a rolling 90 days pause the trader's
  online payments (bank transfer keeps working) while keeping the payout account; the reason and
  counter appear on Settings → Payment methods and in `GET /v1/tenant/summary`. Repeat events
  are idempotent and a lost dispute is final.
- Stock balance updates report failure honestly: Mongoose array filters cannot guard a
  quantity, so the guard lives in the document query and the update checks `modifiedCount`
  with timestamps disabled. Legacy stock rows without a `condition` are healed on write;
  existing databases should run `npm run migrate:stock-conditions` once.
- The product form can define option axes and generate variants, with per-variant prices, SKU,
  location stock, price breaks, and photos; upload is batched across variants and submitted with
  the variant payload.
- Multi-tenant data model: `Tenant`, `TenantInvite`, and `User.tenantId` /
  `tenantRole` / `membershipStatus`. Registration creates a tenant owned by the
  new user; subscriptions and payments belong to the tenant, and stores/products
  are tenant-scoped.
- Tenant middleware that re-reads membership from MongoDB on each scoped
  request, so role changes and removals apply immediately. Tenant roles are
  `owner` / `manager` / `staff`, separate from the platform role (now `user` by
  default).
- Team endpoints under `/v1/tenant` for the business summary, members, role
  changes, removal, and invitations; public `/v1/invites` endpoints for invite
  inspection and acceptance. Invite tokens are hashed at rest, single-use, and
  expire after 7 days. Existing accounts must be signed in as the invited email;
  new accounts are created and auto-logged-in.
- Idempotent `npm run migrate:tenants` backfill for users, stores, products,
  subscriptions, and payments, including dropping legacy per-user unique indexes.
- Subscription checkout for tenant-level NGN plans through Paystack, with
  server-configured plan codes, persisted payment/subscription state, and
  signed-webhook processing. Pending payments are now verified with Paystack on
  the first checkout-status lookup; attempts are throttled and atomically
  claimed so the browser callback and webhook cannot double-verify. A successful
  callback is confirmed before the success page is shown.
- A 7-day no-card free trial: `POST /v1/subscriptions/trial` creates a trialing
  subscription and marks the user onboarded without contacting Paystack or
  storing a card. One trial per tenant; a later payment activates the paid plan
  while keeping trial dates as history. `GET /v1/subscriptions/current` exposes
  trial/subscription state and lazily marks expired trials; the trial workflow
  and `/cron-subscriptions` close stale trials. Expiry keeps reads open but
  blocks subscription-gated writes until the business renews. Owners can cancel
  a trial or paid subscription from Settings → Billing and open Paystack's
  hosted card management link while active. Paystack subscription codes are
  stored on `subscription.create` regardless of local trial/paid status, and
  renewals match by code or by saved customer code + plan so a renewal still
  applies when the code was previously missing.
- `GET /v1/stores` lets onboarding restore its store ID after a failed payment
  or when returning from the dashboard, instead of restarting at step 1.
- `PATCH /v1/stores/:storeId/default` is owner-only and marks one location as
  the business default; deleting it promotes the oldest remaining location.

### Client

- React/Vite SPA with a home page, login and registration pages, account
  verification, forgot-password, and reset-password flows.
- Dashboard **Account** page (`/dashboard/account`) shows the signed-in profile,
  downloads a JSON data export, and deletes the account after password plus
  typed `DELETE` confirmation.
- Router middleware for guest and authenticated route handling, using the
  session query.
- A mobile dashboard switcher sticks under the dashboard navbar and shows only
  the section the current page belongs to (e.g. Products / Locations /
  Transfers while under Stock), highlighting the current path; the full
  sidebar remains the desktop navigation.
- The dashboard home shows today's collected sales, a live setup checklist
  (business details, location, products, payout account, customer, invoice),
  a last-7-days sales bar chart and a "money owed to you" card.
- Location management at `/dashboard/locations` supports adding the first
  location with validated business details, plus editing and guarded deletion.
  The responsive location cards show per-location item counts, retail stock
  value, and low-stock counts, incoming transfers, and archive state. Owners can
  mark any location as the business default with a star action; it is shown as
  Main, sorted first, used as the transfer form's starting location, and ordered
  first in product stock inputs. Search, shop/warehouse filters, and an archived
  view are kept in the URL. Each location opens a detail
  page with its stock summary, product stock, incoming transfers, a needs-
  attention filter, directions and WhatsApp share actions, stock adjustment and
  stock count dialogs, and an activity feed. Move-stock
  and add-stock actions link to the existing transfer and filtered product
  flows. Run-out estimates remain unavailable until sales velocity data exists.
- Dashboard product detail and edit flows use the tenant-scoped product APIs.
  The shared validated form loads existing details, prices, quantity breaks,
  location stock, and photos; edits can add or remove photos and update stock
  across locations.
- Reset-password page displays live feedback for each password rule.
- Protected onboarding form for creating stores. After a successful creation,
  the flow continues through product setup and a recurring subscription plan
  choice. Unverified users are redirected to account verification. Once
  payment is confirmed, the user is routed to a success page that shows the
  selected plan, amount paid, billing cadence, subscription status, next
  billing date, and payment reference, with links to the dashboard or home.
- Team management page with invite form, members, role changes, and pending
  invitations; public invite acceptance page for new and existing accounts;
  an access-removed page for ex-members; and a dashboard shell that shows the
  business name, tenant role, team link, and sign out. Login honours
  `redirectTo` so invited users can log into the right account.
- Step 4 now offers a primary "Start 7-day free trial" action and a secondary
  "Pay now" action, with an active-trial notice, a 3-minute cap on payment
  polling, and honest copy about trial conversion. A trial-specific success
  page shows the plan, price after trial, status, and trial end date. The
  dashboard shows a soft trial/expiry banner with an upgrade action.
- Onboarding progress (step, form draft, store ID, and checkout reference) is
  saved in `localStorage` and restored on the next visit. Missing prerequisites
  fall back safely, and Paystack redirect parameters survive login/verification
  redirects. Progress is cleared after confirmed success and on registration; the onboarding
  Logout button keeps it so the user can resume after signing back in.
- Dashboard visual pass: duplicated hex values were replaced with `DESIGN.md`
  tokens across the dashboard home, products list/detail/form, locations
  list/detail, transfers, and shared table/pagination components. Stock and
  transfer status colours now come from `client/src/lib/status.ts`, and native
  form controls share `FIELD_CLASSES` from `client/src/lib/form-styles.ts`.
  Custom inputs gained visible `focus-visible` rings, icon-only controls meet
  44px targets with accessible names, decorative icons are `aria-hidden`, and
  loading copy uses `…`. The sidebar active state uses the documented
  `brand-soft`/`brand-forest` pair, and its plan card no longer overlaps links.
  Non-existent links in the products empty state (`/dashboard/products/new`) and
  sidebar plan card (`/billing`) were pointed at real routes.
- Fixed creating a product with variants from the dashboard: the form resolver
  no longer requires the flat retail price while variants are enabled (the
  price is validated in the non-variant submit branch), and the client stock
  schemas now accept the optional `condition` field (`new`/`damaged`) that the
  server already supports. The products empty state also got a distinct
  archived-view message and the shared empty-panel styling.

### Later additions (2026-12-16 → 2026-12-24)

- **AI order capture (text, photo, voice):** owner-enabled per business; turns
  pasted order text, a notebook/receipt photo, or a voice note into a reviewed
  invoice draft. Vendor-agnostic provider adapter configured by `AI_*` env vars
  (feature hidden / 503 when unconfigured); Mongo-first product matching with
  optional Upstash Vector fallback (hybrid index, one namespace per tenant);
  store-scoped; monthly per-tenant cap (500 drafts, released on failure); audit
  rows for parses and settings; capped output (`max_tokens: 800`) and a 24h
  cache of repeat text extractions. AI never issues an invoice — the existing
  issue path still validates stock, credit and pricing. Photos are not stored;
  confirmed drafts teach product aliases and prefill supplier receipts.
- **Data-quality suggestions:** duplicate customer/product candidates surfaced
  for review, plus supplier-receipt reuse.
- **Global search palette:** Cmd/Ctrl+K on desktop, icon on mobile; customers
  (name/phone), products (name), invoices (number) and sidebar pages, reusing
  existing scoped list endpoints with location access enforced by the API.
- **Offline capture:** offline invoices sync with a client-generated
  `idempotencyKey` (replay returns the original invoice); the client keeps an
  IndexedDB outbox and cached catalogue, with failed items marked "needs
  attention". The AI order-capture sheet keeps its typed/pasted message on the
  device for 30 days; the automatic background parse queue remains deferred.
- **Billing hardening:** renewal matching fallback (see Server above),
  subscription cancellation/card update flows, cancelled-trial handling, and
  richer trial/dunning workflows.
- **Repository policy:** proprietary `LICENSE`, `SECURITY.md` (private
  reporting at support@ownashop.com, 3-business-day acknowledgement / 30-day
  fix targets), `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `.github/CODEOWNERS`,
  and `DEPLOY.md` Paystack webhook event checklist.

### Platform admin portal (Phase 1 read-only 2026-12-25; Phase 2 business controls 2026-12-26)

- **Staff accounts and access guards:** `admin` and `super_admin` are separate
  platform-staff roles with no tenant membership. `npm run admin:grant` is the
  only way to create or promote staff (`--email`, `--name` when creating,
  `--role admin|super_admin`, `--dry-run`); it refuses tenant members, never
  demotes, revokes existing sessions on promotion, and writes an
  `admin_granted` audit row. Every `/v1/admin/*` route and `GET /v1/auth/users`
  runs `noStore`, `strictLimiter`, `verifySession`, then a DB-fresh
  `requireAdminCapability` that re-checks staff role, `isSuspended`, TOTP 2FA
  and absence of any `member` row on each request. Admins without 2FA receive
  403 with `details.code = "ADMIN_2FA_REQUIRED"`. The `/admin/login` screen
  sends `portal: "admin"` to `/v1/auth/login`, and the server refuses every
  non-staff account (or staff role that still has a `member` row) before
  creating a session or pending 2FA challenge: a correct password gets 403
  `ADMIN_ACCESS_DENIED_MESSAGE` and no cookie/session row, while a wrong
  password stays a generic 401. Staff accounts cannot delete themselves through
  trader account deletion.
- **Tenant suspension boundary:** `tenant.suspendedAt` is a full access block
  (business records and `member` rows are preserved for staff review), separate
  from `paymentsSuspendedAt`, which only disables online checkout. Suspension
  blocks new Better Auth sessions and existing tenant-member sessions.
  Suspend/restore and online-payments pause/resume are exposed only to
  `super_admin` staff through the Phase 2 endpoints below.
- **Admin read API:** `GET /v1/admin/overview`, `/businesses`, `/businesses/:tenantId`,
  `/audit`, `/operations`, and `/webhook-events`, all GET-only, strict-schema
  validated, and `Cache-Control: no-store`. Responses are built from local
  MongoDB only (no live Paystack/Brevo/QStash/Cloudinary/Upstash calls) and
  exclude customer PII, email bodies/recipients, raw webhook payloads, provider
  secrets and password hashes. Every successful read writes exactly one audit
  row (`admin_overview_viewed`, `admin_businesses_listed`,
  `admin_business_viewed`, `admin_tenant_audit_viewed`,
  `admin_platform_audit_viewed`, `admin_operations_viewed`,
  `admin_webhook_events_viewed`) whose metadata omits search text and other
  sensitive values. Operations health reports integration configuration
  presence, cron heartbeats, email queue depth/failures, webhook counts and
  stale pending payments; alerts are derived from the same local state.
- **Webhook capture and heartbeats:** verified Paystack deliveries store one
  minimal, TTL-bounded `WebhookEvent` row (normalized event type, reference,
  tenant when known, outcome `applied > duplicate > ignored` with `mismatch`
  and `error` taking precedence) with no raw body, headers or secrets; rejected
  or unsigned requests store nothing. Cron runs record success/error
  heartbeats used by operations health.
- **Admin portal UI (`/admin`):** separate top-level route branch with its own
  root/SEO (`noindex`), error boundary and shell (dark ink chrome, lime active
  indicators, mobile-first, 44px targets). Screens: login, 2FA enrollment
  (reusing Better Auth `/v1/auth/2fa/enable` + `/confirm`, showing TOTP URI/QR
  and backup codes once), overview, businesses directory (URL search/status/
  subscription/page/limit), business detail (counts, team, recent payments and
  activity, link to full tenant audit), platform audit (URL filters, optional
  `tenantId`), operations health, and webhook events (URL filters/page).
  Unauthenticated visitors go to `/admin/login`; non-staff credentials entered
  on the admin login are refused by the server before any session is created,
  and any signed-in non-staff session is signed out with an access-denied
  message. Client staff classification mirrors the server boundary: a session
  must have an `admin`/`super_admin` role and no tenant membership (`tenantId`
  empty). A staff-role account that still belongs to a business stays on the
  trader `/dashboard` and is never redirected into admin routes. Staff without
  2FA go to `/admin/setup-2fa`; trader guards redirect real staff accounts away
  from the tenant dashboard/onboarding. Unknown `/admin/*` paths render an
  in-shell not-found page.
- **Admin business controls (Phase 2, 2026-12-26):** four audited mutations,
  all `super_admin` only (both staff roles keep read access; `admin` gets 403
  `details.code = "ADMIN_SUPER_ADMIN_REQUIRED"`):
  `POST /v1/admin/businesses/:tenantId/suspend` (`SUSPEND`),
  `/restore` (`RESTORE`), `/payments/pause` (`PAUSE`), and `/payments/resume`
  (`RESUME`). Every mutation runs after the DB-fresh `requireAdminCapability`
  and `requireSuperAdminCapability`, strict-Zod param/body validation, and
  exact confirmation validation; suspend/pause require a trimmed 1–300 char
  reason, restore/resume accept an optional reason. Responses return only
  `{ changed: boolean }` with `Cache-Control: no-store`. Repeats are no-ops
  (`changed: false`) that write no audit row and keep original state/reason.
  Services own exactly one audit row per transition
  (`business_suspended`/`business_restored`/`business_payments_paused`/
  `business_payments_resumed`) with actor role/IP/user-agent; audit metadata
  is reason-only when supplied and truncates at 200 chars while the tenant
  reason field stores up to 300. Suspension (`suspendedAt`) and payments pause
  (`paymentsSuspendedAt`) are independent: restore/resume never clear the
  other control, and derived standing precedence stays
  `suspended > payments_paused > active`. Manual resume is allowed even with
  lost chargebacks inside the 90-day window; the next lost chargeback can
  auto-pause again. No `Tenant` schema change/migration (`paymentsSuspendedBy`
  deferred; actor is in the audit trail). Client business detail adds a
  "Business controls" card with super-admin-gated dialogs (consequence copy,
  reason counter, exact confirmation, 44px buttons, pending states, toasts);
  it invalidates the detail, business lists, overview, and audit queries, and
  handles `ADMIN_SUPER_ADMIN_REQUIRED` by invalidating the session query with
  a toast. `StandingDetails` renders suspension and payments-pause details
  independently instead of keying off `status`.
- **Admin staff management (2026-12-28):** `GET/POST /v1/admin/staff` and
  `POST /v1/admin/staff/:userId/{promote,demote,suspend,restore,revoke-sessions,reset-2fa}`,
  all behind the existing DB-fresh staff guards (`noStore`, `strictLimiter`,
  `verifySession`, `requireAdminCapability`); mutations also require
  `requireSuperAdminCapability` (403 `ADMIN_SUPER_ADMIN_REQUIRED`). Reads are
  available to both staff roles; the list is restricted to staff-role accounts
  with zero `member` rows, supports search/role/status/page/limit filters, and
  returns a minimal DTO (no credentials or auth secrets). Staff creation
  reuses `grantAdmin` in `refuse` mode, normalizes email, refuses duplicates
  and business members, revokes any sign-up session, and returns a generated
  one-time password once in the response only. Every mutation validates strict
  Zod param/body schemas and exact confirmation phrases (`PROMOTE`, `DEMOTE`,
  `SUSPEND`, `RESTORE`, `REVOKE`, `RESET`), returns `{ changed: boolean }`
  (idempotent no-ops write no audit row), and writes one service-owned audit
  row per actual change (`staff_created`, `staff_promoted`, `staff_demoted`,
  `staff_suspended`, `staff_restored`, `staff_sessions_revoked`,
  `staff_two_factor_reset`; reads record `admin_staff_listed`) with
  actor/IP/user-agent. Suspension requires a reason; reset-2fa requires a
  reason and deletes Better Auth `twoFactor` rows plus user-scoped
  `verification` records, flips `twoFactorEnabled` off and revokes sessions.
  Self-action is refused for demote/suspend/revoke-sessions/reset-2fa, and the
  last active super admin cannot be demoted or suspended. Client adds a
  `/admin/staff` page (lazy route with `noindex` SEO and a Staff nav item),
  URL-driven filters, desktop table/mobile cards, read-only notice for
  `admin`, a create dialog that shows and copies the one-time password once
  without persisting it, and a manage dialog with per-action confirmation
  forms; mutations invalidate only the staff and admin audit queries.
- **Deployed admin staff management (2026-12-28, staging only):** merged in
  PR #134 (`2117403`) with all CI checks green (server typecheck + full test
  suite including `admin-staff.integration.test.ts`, client lint/build/tests,
  e2e smoke, GitGuardian). Render `ownashop-staging` is live at `2117403` and
  Vercel `ownashop` staging preview is READY at `2117403` with
  `SENTRY_RELEASE` matching the commit; `https://ownashop-preview.vercel.app`
  serves `/admin/staff` and the staging bundle includes the staff chunk and
  calls only `https://ownashop-staging.onrender.com/v1`. Live staging smoke
  against `https://ownashop-staging.onrender.com` (existing staging super
  admin session, no credentials printed) passed **22/22 checks**: staff list
  filters/DTO/`no-store`, no secret material, invalid query and anonymous
  rejections, self-action guards for demote/suspend/revoke/reset, no-op
  promote/restore with unchanged super-admin state, create validation, and
  unknown-target 404. Production was not touched.
- **Staff management CodeQL fix and production promotion (2026-12-28):**
  promotion PR #136 initially failed CodeQL with three high alerts in the new
  staff code: the email regex in `grantAdmin` and two query-construction alerts
  in `listAdminStaff`. PR #137 (`12a5b90`) replaced the email regex with a
  linear validator and narrowed staff list inputs to literal strings (role
  wrapped in `$eq`); all checks including CodeQL passed. PR #136 was
  squash-merged to `main` at `7f9f421`, and `main` was merged back into
  `staging` at `6e6c0bf`. Render production `ownashop-api` and Vercel
  production are live at `7f9f421`; Render `ownashop-staging` is live at
  `6e6c0bf` and the live staging smoke re-passed 22/22 checks. Production
  probes: `/health` 200, `/admin/staff` SPA 200, unauthenticated
  `/v1/admin/staff` 401 with `no-store`, and the production bundle includes the
  staff chunk and points at `https://ownashop-api.onrender.com/v1`. The staging
  Vercel preview remains at `2117403` because the later server/docs-only commits
  hit the ignored-build step (client code unchanged).
- **Production backup super-admin bootstrap (2026-12-28, owner-approved):**
  created a second verified `super_admin` staff account against
  `ownashop_prod` via `admin:grant` and enrolled TOTP 2FA, verifying
  `/v1/auth/me` role/2FA state and the staff directory. Credentials/TOTP
  material were kept only in local temp files outside the repo and never
  logged or committed. Owner follow-up completed 2026-12-29: owner rotated
  the production super-admin password, enrolled TOTP in an owner-controlled
  authenticator, and the temporary production credential files were removed.
- **Production staff bootstrap and live smoke (2026-12-28, owner-approved):**
  bootstrapped the first production super_admin account against
  `ownashop_prod` using `admin:grant` with Render production env vars read
  in-process (never printed). The one-time password was captured only in a
  local temp file outside the repo and never logged or committed. Enrolled
  TOTP 2FA via the production API (secret kept only in local temp state),
  then ran a 28/28-check production API smoke as that staff account (login +
  2FA, overview, staff list safe DTO/filters/`no-store`, no secret material,
  anonymous 401, self-action guards, no-op promote/restore, unknown-target
  404) and a 1/1 Playwright production UI smoke at
  `https://ownashop.vercel.app/admin/login` -> TOTP -> `/admin/overview` ->
  `/admin/staff` with the Staff nav item and Add staff control. No business,
  tenant, or member records were created or modified; production gained the
  staff user, its sessions and staff-creation audit row. Owner follow-up
  completed 2026-12-29: the production super-admin password was rotated,
  TOTP was enrolled in an owner-controlled authenticator, and the temporary
  credential files were removed.
- **Admin support actions (Phase 3, 2026-12-29):** four `super_admin`-only
  local-record repair endpoints behind the existing DB-fresh staff guards and
  strict Zod param/body validation: `POST /v1/admin/webhook-events/:eventId/retry`
  (`RETRY`), `POST /v1/admin/email-queue/:emailId/retry` (`RETRY`),
  `POST /v1/admin/businesses/:tenantId/subscription/reconcile` (`RECONCILE`),
  and `POST /v1/admin/businesses/:tenantId/subscription/apply-payment`
  (`APPLY`). All require a trimmed 1–300 char reason, return only
  `{ changed: boolean }` with `Cache-Control: no-store`, write no audit row on
  denial/validation/404/409/no-op, and no provider API is ever called from these
  routes. Webhook retry re-runs the existing idempotent invoice or subscription
  payment processor in a `localOnly` mode only for failed `charge.success`
  deliveries with a reference whose pending local payment (pending subscription
  first, then pending invoice) matches the delivery's business; the processor
  commits local payment state but suppresses all post-commit side effects (no
  QStash workflow cancellation, analytics capture, notification, receipt email
  or processor audit row), leaving exactly the one `webhook_event_retried` row.
  Other event types/outcomes, missing references and tenant mismatches return
  409, and no pending record is a no-op. Email retry selects only
  status/retry counters/tenant (never recipient, subject, body or error text),
  atomically requeues dead failures (`retryCount >= maxRetries` → queued with
  fresh budget and cleared error fields; `maxRetries` is raised to at least 1 so
  a zero-budget row cannot stay stuck), makes retrying failures due now without
  changing counters, re-reads on a lost race, refuses `sent`/`sending` with 409,
  and never sends mail (the cron owns delivery). Subscription reconcile derives
  status from stored local dates only (including inverse recovery of expired
  rows and a missing `trialEndsAt` derived from `trialStartedAt`);
  apply-payment restores plan/status/period end/`lastPaymentReference` from the
  latest succeeded local `SubscriptionPayment` whose `periodEnd` still covers
  now, mirrors webhook activation (only a `non_renewing` subscription stays
  non-renewing; a cancelled trial or expired row with a covering payment becomes
  active and renewing and clears `cancelledAt`), uses the later period end and
  clears stale trial/dunning workflow run IDs. Audit actions are `webhook_event_retried`, `email_queue_retried`
  and `subscription_repaired` (platform group) with safe primitive metadata.
  Client adds a shared `SupportActionDialog` (required reason counter, exact
  confirmation, pending state, stale-session handling), `lib/admin-support.ts`
  helpers/schemas/tests, email requeue/retry-now buttons on `/admin/operations`,
  `retry locally` actions and read-only reasons in the webhook events panel,
  and a `Subscription repair` card on `/admin/businesses/:tenantId` with a
  drift note for super admins (read-only note for `admin`). Mutations refresh
  only the affected admin queries and leave sessions alone. Merged to `staging`
  in PR #140 (`32e5a13`); Render `ownashop-staging` and the Vercel preview
  (`ownashop-preview.vercel.app`) are live at that commit. Live staging smoke
  as the staging super admin passed **22/22** existing staff checks plus
  **15/15** Phase 3 checks (anonymous 401 + `no-store`, operations/businesses
  reads, strict validation/confirmation rejection, unknown event/email/tenant
  404s; no records mutated and no credentials printed). Promoted to `main` in
  PR #142 (`f43f199`) with CI/CodeQL green; Render `ownashop-api` and Vercel
  production are live at `f43f199` (production Phase 3 smoke 15/15 checks, same
  safe non-mutating probes; production bundle serves the Phase 3 chunk and
  targets only `https://ownashop-api.onrender.com/v1`). `main` was merged back
  into `staging` at `c84d5a4`.
- **Admin password recovery (2026-12-27):** `POST /v1/auth/forgot-password`
  now accepts an optional `portal: "admin"` marker (client and server Zod).
  With the marker, a reset email is sent only when the account has an
  `admin`/`super_admin` role **and** zero `member` rows; traders, staff-role
  accounts with a `member` row, unknown emails, and invalid portal values still
  get the generic 200 `"If that email has an account, a reset link is on its
  way."` with no email queued (invalid portal values fail validation with 400).
  `sendResetPassword` builds `/admin/reset-password?token=...` for eligible
  staff and `/reset-password?token=...` for every other account, so the trader
  forgot/reset flow is unchanged even when a staff-role tenant member starts
  from the trader endpoint. Tokens remain single-use, 15-minute, hashed, and a
  successful reset revokes all sessions; auth hooks keep auditing
  `password_reset_requested` and `password_reset`. No session is created by
  recovery or reset; the admin login still requires TOTP 2FA. Client adds
  `/admin/forgot-password` (admin guest guard, portal marker, generic success
  copy, back to `/admin/login`), `/admin/reset-password` (deliberately
  unguarded so signed-in staff can open the emailed link; missing-token state;
  shared `PasswordResetForm` with strength meter also used by the trader reset
  page), a "Forgot password?" link on `/admin/login`, and a "Reset password"
  action in the admin sidebar and mobile drawer behind a confirmation modal
  that requests an admin-portal link for the signed-in staff email. The shared
  reset form clears the cached client session on success so login guards do
  not bounce a revoked session back into the portal.
- **Deployed admin password recovery (2026-12-27):** merged in PR #120
  (`05464e7`) and live on Render (`ownashop-api` and `ownashop-staging`) and
  Vercel production (`ownashop`; staging also READY) at that commit. Production
  and staging `/health` return 200 and `/admin/forgot-password` and
  `/admin/reset-password` serve the new SPA. Deployed API probes against
  `https://ownashop-api.onrender.com` and
  `https://ownashop-staging.onrender.com`: `POST /v1/auth/forgot-password` with
  `portal: "trader"` returns 400 validation error, while the `portal: "admin"`
  and plain requests for an unused `.invalid` address return the generic 200
  (no email queued); unauthenticated `GET /v1/admin/overview` returns 401 with
  `Cache-Control: no-store`. `client/e2e/admin-recovery.spec.ts` was updated to
  stub both local `/api/v1/*` and deployed `/v1/*` API paths, and passes 4/4
  against `https://ownashop.vercel.app` and
  `https://ownashop-staging.vercel.app` with stubbed APIs (no production auth
  writes or email sent). Live staff sign-in/reset-email smoke remains subject
  to the production database decision below.
- **Single-project Vercel staging with a `staging` branch (2026-12-27):**
  created a permanent `staging` branch from `main`; Render staging
  (`ownashop-staging`) now tracks `staging` while production (`ownashop-api`)
  remains on `main`. Vercel `ownashop` serves production from `main` and the
  staging branch preview at `https://ownashop-preview.vercel.app`
  with a branch-scoped Preview `VITE_API_URL` pointing to
  `https://ownashop-staging.onrender.com/v1`; staging Render `CLIENT_URL` was
  updated to that domain. Vercel `ssoProtection` is disabled on `ownashop` so
  the staging preview domain is public (other preview URLs are public too; never
  put secrets in `VITE_*`). CI now runs on pushes to `staging` as well as
  `main`/`master` and PRs. Feature PRs target `staging` and squash-merge there;
  promotion PRs (`staging` -> `main`) also squash-merge because `main` enforces
  linear history, and `main` is merged back into `staging` immediately after
  every promotion or hotfix. Merged in PR #124 into `staging` and promoted by
  PR #125 (`e3e49fa`) to `main`; Render production and staging are live on the
  matching commits and Vercel production is READY. Post-deploy probes on both
  environments returned 200 for `/health` and the admin SPA routes, each bundle
  points only at its own API, unauthenticated `/v1/admin/overview` returns 401
  with `Cache-Control: no-store`, and password-recovery probes return 400 for
  invalid `portal: "trader"` with generic 200s for valid/plain requests. The
  separate Vercel `ownashop-staging` project was deleted by the owner on
  2026-12-28; MCP confirms only `ownashop` remains and the old project id
  returns 404.
- **Old staging Vercel project deleted (2026-12-28):** the owner deleted the
  retired `ownashop-staging` Vercel project. Vercel MCP lists only `ownashop`
  and the old project id returns 404; `https://ownashop-staging.vercel.app`
  no longer serves the app (404).
- **Dedicated staging preview domain (2026-12-28):** the owner assigned
  `https://ownashop-preview.vercel.app` to the `staging` branch on the
  `ownashop` Vercel project and linked it to all deployments from that branch,
  replacing the generated branch alias. Verified `/admin/login`,
  `/admin/forgot-password`, and `/admin/reset-password` return 200 with the SPA
  root and the bundle calls only
  `https://ownashop-staging.onrender.com/v1`. Render staging `CLIENT_URL` was
  updated to the new domain and staging redeployed at `609386c`; `/health` is
  200, CORS allows `https://ownashop-preview.vercel.app`, unauthenticated admin
  overview is 401 `no-store`, and recovery probes still return 400/generic 200.
- **Promotion after rollout docs and harness fix (2026-12-27):** PR #127
  squash-merged `staging` -> `main` at `31832c6` after docs PRs #126, #128,
  #130 and harness fix #129; `main` was merged back into `staging` at
  `b6de1c9` (`main` is an ancestor of `staging`). CI for both heads passed.
  Render production `ownashop-api` is live at `31832c6` and staging
  `ownashop-staging` at `b6de1c9`. Vercel canceled the new deployments because
  the commits changed no client files and the project's Ignored Build Step
  skipped the build; production aliases still point to the READY deployment at
  `e3e49fa` and staging aliases to the READY deployment at `babf265`.
  Re-verified production and staging: `/health` 200, `/admin/login`,
  `/admin/forgot-password`, and `/admin/reset-password` 200, production bundle
  calls only `ownashop-api.onrender.com` and staging bundle only
  `ownashop-staging.onrender.com`, unauthenticated `/v1/admin/overview` 401
  with `Cache-Control: no-store`, and forgot-password returns 400 for
  `portal: "trader"` with generic 200 for `portal: "admin"`/plain. The old
  `ownashop-staging` project was later deleted by the owner (confirmed
  2026-12-28).
- **Deployed Phase 1 (2026-12-26):** merged in PR #114 (`984390f`) and live on Render
  (`ownashop-api` and `ownashop-staging`) and Vercel production at that commit.
  Production health returns 200, `/admin/login` serves the SPA, and
  unauthenticated `GET /v1/admin/overview` returns 401 with `Cache-Control:
  no-store`. In the local `ojahub` database, the one remaining staff account
  (`super-test@example.com`) is a `super_admin` with zero memberships and 2FA
  enabled; the deployed API's `ownashop-prod` database is empty, so the
  account does not exist there (see the database mismatch note below). `npm run
  migrate:stock-conditions -- --dry-run` and `npm run migrate:carried-balances --
  --dry-run` both reported 0 rows, but that check ran with `server/.env`
  against `ojahub`, not against the deployed `ownashop-prod` database (the
  older `migrate:tenants` script no longer exists).
- **Deployed Phase 2 (2026-12-26):** merged in PR #117 (`c9eb6f9`) and live
  on Render (`ownashop-api` and `ownashop-staging`) and Vercel production
  (`ownashop`; staging build also READY at that commit). Production and
  staging `/health` return 200; `/admin/login` serves the new SPA;
  unauthenticated `GET /v1/admin/overview` and `POST
  /v1/admin/businesses/:tenantId/suspend` both return 401 with `Cache-Control:
  no-store` (no session, no mutation). A Playwright smoke against
  `https://ownashop.vercel.app/admin/businesses/:tenantId` (mocked API) confirmed
  the deployed bundle renders the Business controls card and suspend dialog
  with required reason and exact confirmation fields.
- **Production database mismatch (2026-12-26):** the deployed API at
  `https://ownashop-api.onrender.com` (commit `181d022`) reads the
  `ownashop-prod` database, which is empty (0 `user`, `tenants`, `member`,
  `account`, `twoFactor` documents), not the local `ojahub` database that holds
  `super-test@example.com`, E2E Textiles and the other test tenants. A real
  production login with the supplied credentials returns generic `401 Invalid
  email, phone, or password`; Better Auth logs `User not found`, and the failed
  probes wrote two `signin_failed` audit rows to `ownashop-prod`. No business
  state was changed. Earlier notes calling `ojahub` data or migration dry-runs
  "production" were incorrect; production staff/data setup needs a deliberate
  database decision before live mutation smoke can run there.
- **Interactive super-admin business-controls smoke (2026-12-26, local):**
  36/36 real Playwright assertions passed against the Vite client
  (`http://localhost:3900`) and local Express API (`http://localhost:3800`,
  database `ojahub`), with no API mocks, using the real staff password login and
  a generated TOTP. On E2E Textiles (`6b29248c8cf1a5b51fee599a`): the suspend
  dialog rejected an empty reason and confirmation; suspend showed `Business
  suspended.`, refreshed controls, stored `suspendedBy` and the reason, and
  wrote one `business_suspended` audit row with `actorRole: super_admin`;
  repeating suspend returned `200 { changed: false }` with `Business was already
  suspended.`, wrote no row and kept the original reason. Pause payments while
  suspended showed `Online payments paused.`, refreshed both states and the
  independence note, wrote one `business_payments_paused` row with
  `super_admin` and the reason; repeating pause returned `200 { changed: false
  }` with no row and preserved the reason. Restore with the optional reason
  omitted showed `Business restored.`, cleared only suspension fields including
  `suspendedBy` while payments stayed paused, and wrote one `business_restored`
  row with `super_admin` and no reason; repeating restore was a no-op
  (`Business was not suspended.`) with no row. Resume with a whitespace-padded
  optional reason trimmed it to `Live smoke complete`, showed `Online payments
  resumed.`, restored active state with both controls clear, wrote one
  `business_payments_resumed` row with `super_admin` and the trimmed reason;
  repeating resume was a no-op (`Online payments were not paused.`) with no row.
  UI sign-out completed through `/admin/login` (`Signed out.`). Final DB state:
  `isActive: true` with no `suspendedAt`/`suspendedReason`/`suspendedBy` and no
  `paymentsSuspendedAt`/`paymentsSuspendedReason`; audit deltas were exactly +1
  for each successful transition and +0 for all four repeats. Two browser
  console 401s were expected unauthenticated session probes before login.
  Temporary smoke scripts and screenshots were removed.
- **Deferred (admin portal):** stock adjustments and the AI toggle remain
  unimplemented; Phase 2 business controls, staff management and Phase 3
  support actions are implemented (webhook replay and email retry are local
  record repairs only, never provider calls). Phase 3 was promoted to
  production on 2026-12-29 (PR #142, `f43f199`) and verified with a 15/15 safe
  smoke.

### Tiered KYC verification (v1 — 2026-12-29)

- **Foundation:** `Tenant` tracks `verificationTier` (0/1), `onlineCollectionsKobo`
  (lifetime applied online invoice collections, incremented inside the
  invoice-payment webhook transaction) and a 80%-warning dedupe marker. Tier 1
  threshold is ₦25m, warning at ₦20m; Tier 2 (₦75m), CAC and proof-of-address
  are deferred. At the cap or when a checkout would cross it, new online
  checkouts are refused before pending-payment creation and the public bill page
  falls back to bank transfer with the existing paused-payments message. Cash,
  manual, offline and recorded bank-transfer payments are unaffected.
- **Tier 1 verification:** owner-only `GET`/`POST /v1/tenant/verification`
  (`noStore`, strict Zod, `strictLimiter`) sends only the BVN or NIN number to
  Prembly via an adapter and compares the returned record with the submitted
  full name and date of birth locally (`PREMBLY_SECRET_KEY` optional with a
  `test_sk_`/`live_sk_` prefix check; unconfigured returns 503, never a
  rejection). Retryable provider/network codes are retried with a
  bounded backoff, idempotency key and timeout. The state machine is
  `pending → verified | rejected | manual_review` with a unique active-slot
  index per tenant, a ~3 failed-attempt cap per 24 hours, masked last-4-digit
  storage only (never raw ID, provider record or photo), audit rows, in-app
  notifications and outcome emails. Provider errors do not consume attempts.
- **Admin review:** both `admin` and `super_admin` staff can list
  `GET /v1/admin/verifications` and approve/reject
  `POST /v1/admin/verifications/:submissionId/{approve,reject}` with strict
  validation, exact `APPROVE`/`REJECT` confirmation, optional approve / required
  reject reason, idempotent `{ changed }`, audit rows and trader
  notification/email. The admin business detail response includes a
  `verification` card; list access is audited.
- **Client:** `/dashboard/settings/verification` (settings nav with warning
  badge) shows threshold progress, cap/warning states, owner-only submission
  form with privacy copy, and submission result states; admin
  `/admin/verifications` queue with status filters, pagination, mobile cards and
  review dialogs works for both staff roles; business detail shows a
  verification card. Notification category `verification` added to the client.
- **Docs/privacy:** `/privacy`, `PRIVACY.md` (Prembly sub-processor and
  identity-verification retention), `Guide.md`, `.env.example` updated; account
  export/deletion now include/remove masked verification submissions.
- **Coverage:** server unit tests (`kyc.test.ts`, `prembly.test.ts`), the
  `kyc-verification.integration.test.ts` suite (threshold counting/warning/cap
  gating, submission attempts/masking/manual review, admin/owner access),
  client `kyc.test.ts`/admin filter tests and validations.
- **Status:** PR #147 merged to `staging` at `1054b4e`; Render
  `ownashop-staging` is live and the staging API smoke passed 12/12. Not yet
  promoted to production.

### Beta readiness: disclosures, offline scope and default-off beta agreement gate (2027-01-01)

- **Privacy disclosures:** `/privacy` and `PRIVACY.md` now disclose optional AI
  order capture through OpenCode's inference API (DeepSeek for text/photo order
  extraction, Whisper for voice transcription; only when the deployment
  configures AI and the business owner enables it; Ownashop does not store
  order photos server-side) and the exact offline scope (cached customers,
  locations and products, device-created invoices awaiting sync, queued
  cash/manual payments, an account marker; no cached server invoice list or
  invoice details). Added beta-agreement acceptance evidence to account data
  and export. KYC wording preserved.
- **Beta agreement gate (default off):** optional `BETA_AGREEMENT_VERSION` env
  with an immutable server-side document catalog in
  `server/src/libs/beta-agreement.ts` that ships **empty** (no draft or
  placeholder legal text). An unknown configured version fails startup. Public
  `no-store` `GET /v1/legal/beta-agreement` returns `{ enabled: false }` while
  off or the exact approved document while active; client `/beta-agreement`
  renders loading, disabled, retry and document states.
- **Enforcement and evidence:** while active, `POST /v1/auth/register` and every
  `POST /v1/invites/accept` path (existing account, already member, new
  account) require the exact active version, returning `400` with
  `"Review and accept the current Beta Agreement to continue."` before creating
  a user/workspace or claiming the invite. Successful acceptance stores
  `betaAgreementVersion` and server-time `betaAgreementAcceptedAt` on the user
  and, for invite joins, atomically on the invitation (`releaseInvite` unsets
  evidence on downstream failure). Existing accounts are not retroactively
  prompted. An Express guard before Better Auth permanently blocks the unused
  Better Auth organization-plugin HTTP endpoints (Ownashop owns team/invitation
  flows) and, while active, returns `403` `no-store` for public
  `POST /api/auth/sign-up/email`, OTP sign-in/send routes, social sign-in and
  OAuth callbacks. `emailOTP` also sets `disableSignUp: true`, so OTP sign-in
  cannot create an account even with the gate off; Google is omitted
  server-side, `/v1/auth/providers` returns `google: false`, and
  registration/invite screens hide Google and require an explicit checkbox.
  Activation is blocked on counsel-approved wording, version and effective
  date (`tasks/beta-agreement.md`, `DEPLOY.md`).
- **Offline scope final:** device storage keeps only cached catalogue and
  outbox/queued payments; no server invoice list/detail caching or query
  persistence (documented in `tasks/beta-readiness.md`, Help and cookies page).
- **Docs/tests:** `tasks/beta-readiness.md` marks UptimeRobot/Sentry monitoring
  done (`tasks/operations-runbook.md` §6) and mailbox/MX plus the real dispute
  remain open; updated `DEPLOY.md`, `Guide.md`, `tasks/smoke-test.md`. Server
  unit `beta-agreement.test.ts` (6/6) plus `auth-providers.test.ts` (2/2) and
  full local suite (240 pass / 0 fail / 54 integration skipped because local
  Mongo DNS is blocked); `beta-agreement.integration.test.ts` is registered for
  CI; client tests 210/210, lint 0 errors (2 known warnings), build passes.
  Independent reviewer verdict: PASS.
- **Status:** PR #149 merged into `staging` at `085cd88` with CI green and
  deployed to staging. Safe staging smoke passed 2027-01-01 on commit
  `085cd88` with the gate off: `/v1/legal/beta-agreement` `200 no-store`
  disabled, `/privacy`/`/cookies`/`/beta-agreement` content verified,
  register and invite forms had no agreement link/checkbox, registration
  export had no agreement evidence, disposable trader onboarding/trial and
  test records worked, public invoice checkout completed with a documented
  Paystack test card, staging webhook returned `200` and applied once, a
  signed duplicate returned `200` with outcome `duplicate` and unchanged
  totals, a fake callback reference did not show paid state, and cleanup via
  account deletion left zero tenant/auth rows with login rejected. Only the
  temporary tenant was linked to an existing staging test subaccount for
  test-mode checkout. Gate-active checks remain deferred until
  counsel-approved copy exists. Production remains untouched pending explicit
  owner approval.

## Not yet implemented

- Automatic trial conversion (Paystack card authorization + delayed first
  debit): trials never store a card or auto-charge; the owner starts paid
  checkout explicitly.
- Deferred offline AI parse queue: the message is kept on the device and parsed
  on demand, not automatically in the background when connectivity returns.
  Card payments and online checkout are also online-only; only offline
  cash/manual payments are queued.
- AI provider production readiness: `/privacy` + `PRIVACY.md` now name
  OpenCode's inference API (DeepSeek extraction, Whisper transcription) as the
  optional sub-processor, but legal review of those sub-processor terms remains
  open before enabling live capture in production. Real live extraction also
  requires provider credit, and photo/voice flows are covered only by
  fakes/unit tests so far.
- Live staging/production smoke checks in `tasks/smoke-test.md` still need to be
  run end to end (interactive staff login + 2FA and trader redirect need
  credentials); also confirm the production Paystack webhook is subscribed to
  `subscription.create`, `invoice.update`, `invoice.payment_failed`,
  `subscription.not_renew` and `charge.success`. The existing-database migrations
  dry-ran clean on 2026-12-26 (no rows to change).

## Automated coverage

- Integration tests run against a real replica-set MongoDB and cover money
  transactions (commit, rollback, write-conflict retries), manual/offline
  payment recording with idempotency and concurrent replays, Paystack invoice
  webhooks, partial and concurrent refunds, chargeback reversal/suspension,
  subscription activation and renewals (including missing-code fallback and
  trial-time `subscription.create`), carried balances, notifications and
  change-stream fan-out, account deletion, payment reversal, audit logging,
  carried-balance migration, AI order capture/data quality, and others.
- HTTP integration tests drive the real Express app on an ephemeral port for
  every route family (auth, tenant, inventory, sales, payments, reports,
  subscriptions, webhooks, cron gates), plus staff-only admin access,
  DB-fresh capability gates, suspension boundaries, super-admin business
  controls (permission matrix, validation, idempotent transitions,
  independence, audit safety), staff-only admin password recovery
  (`admin-password-reset.integration.test.ts`), webhook capture, cron
  heartbeats, and the admin read contracts. Unit tests cover subscription plans, billing periods,
  webhook signatures, retry rules, product validation, trial dates, invoice
  math, AI parsing/provider guards, admin alerts, webhook outcome aggregation,
  cron heartbeat health, and related helpers; the client tests include admin
  guard/redirect logic, URL filter parsing, and the admin control
  schemas/helpers (12 tests). The Playwright e2e suite includes stubbed admin
  password recovery screens (`client/e2e/admin-recovery.spec.ts`). CI runs
  typecheck/tests and lint/build on every push and PR, with integration tests
  serial against its replica-set Mongo service.

## Verification

- Dependency security audit (2026-12-27): `npm audit` reports **0
  vulnerabilities** in both `client/` and `server/`. `client/package-lock.json`
  updates `postcss-selector-parser` 7.1.7 → 7.2.1 (drops `cssesc`), and
  `server/package.json` adds a `minimatch` `^11.0.28` override (nodemon's
  vulnerable 10.2.6 nested copy replaced; `npm audit fix` had also bumped
  `semver` to 7.8.6). Verified with `npm audit` in both packages, `nodemon
  --version`, server typecheck, and client lint/tests/build.
- Server TypeScript check: `npx tsc --noEmit -p src/tsconfig.json` — passes
  (2026-12-26; re-ran clean 2026-12-27 after admin password recovery).
- Client tests: `npx vitest run` — **158/158 pass** (2026-12-27), including 39
  admin guard/filter tests (25 in `admin-guards.test.ts`, including the
  staff-role tenant-member check; 14 in `admin-filters.test.ts`), 12 new
  admin business-control helper/schema tests in `admin-controls.test.ts`, and
  `forgotPasswordSchema` portal validation.
- Admin password recovery integration test
  (`server/src/tests/admin-password-reset.integration.test.ts`, run with
  `TEST_MONGO_URI`): **1/1 pass** (2026-12-27). Covers eligible staff link to
  `/admin/reset-password`, no mail for trader/promoted staff-role member/
  unknown under `portal: "admin"`, invalid portal 400, trader fallback link to
  `/reset-password`, single-use reset updating the password and revoking every
  staff session, replay 400, old-password 401, new-password login requiring
  2FA with no session yet, and audit rows for requested/reset.
- Client lint / build: `npm run lint` passes (0 errors, 2 known warnings) and
  `npm run build` passes (2026-12-27).
- Admin staff management (2026-12-28): server `npx tsc --noEmit -p
  src/tsconfig.json` clean; new `admin-staff.integration.test.ts` standalone
  `tsc` clean; client `npm run lint` (0 errors, 2 pre-existing warnings),
  `npm test` (**180/180 pass**, including new `admin-staff.test.ts` and staff
  filter/path cases in `admin-filters.test.ts`), and `npm run build` pass. The
  staff integration suite skips locally without `TEST_MONGO_URI` (no local
  replica-set Mongo/Docker available); CI ran it green with its Mongo service,
  and PR #134's full server, client and e2e checks all passed.
- Admin staff management staging live smoke (2026-12-28): **22/22 checks**
  passed against `https://ownashop-staging.onrender.com` as the existing
  staging super admin (status/summary output only; no credentials, cookies,
  TOTP codes or response bodies printed).
- Admin support actions (2026-12-29): server `npx tsc --noEmit -p
  src/tsconfig.json` clean; `admin-support-actions.integration.test.ts` passes
  against the local replica-set DB (access matrix, validation, webhook retry,
  email retry, subscription reconcile/apply-payment, audit and no-op checks);
  audit catalogue tests pass; client `npm run lint` (0 errors, 2 pre-existing
  warnings), `npm test` (**190/190 pass**, including new
  `admin-support.test.ts`), and `npm run build` pass.
- Admin support actions staging live smoke (2026-12-29): PR #140 CI green
  (server, client, e2e, GitGuardian) and squash-merged to `staging` at
  `32e5a13`; Render `ownashop-staging` and the Vercel preview READY. Live
  staging smoke as the staging super admin passed **22/22** staff checks and
  **15/15** Phase 3 checks (anonymous 401 + `no-store`, admin reads, strict
  validation/confirmation rejection, unknown target 404s for all four routes;
  status/summary output only, no credentials or response bodies printed). No
  records were mutated.
- Admin support actions production promotion (2026-12-29, owner-approved):
  promotion PR #142 CI, CodeQL and GitGuardian green; squash-merged to `main`
  at `f43f199`, the merged `main` was synced back into `staging` at `c84d5a4`.
  Render production `ownashop-api` and Vercel production are live at `f43f199`.
  Production probes: `/health` 200, `/admin/operations` 200, unauthenticated
  `POST /v1/admin/email-queue/.../retry` 401 with `no-store`, production bundle
  includes the Phase 3 `business-detail` chunk and targets only
  `https://ownashop-api.onrender.com/v1`. Production Phase 3 smoke as the
  production super_admin passed **15/15** checks (admin operations/businesses
  reads, strict validation/confirmation errors, unknown target 404s for all
  four routes); no records were mutated and no credentials/responses printed.
- Production admin staff smoke (2026-12-28, owner-approved): API **28/28
  checks** passed against `https://ownashop-api.onrender.com` as the newly
  bootstrapped production super_admin (login + TOTP, overview, staff list
  filters/safe DTO/`no-store`, anonymous rejections, self-action guards,
  no-op cases, unknown-target 404); Playwright production UI smoke **1/1
  pass** through `/admin/login` -> TOTP -> `/admin/overview` ->
  `/admin/staff`. No credentials or TOTP values were printed or committed.
- Admin recovery browser smoke (`client/e2e/admin-recovery.spec.ts`, Playwright
  against the local Vite dev server with stubbed API): **4/4 pass**
  (2026-12-27). Covers `/admin/login` → `/admin/forgot-password` link, the
  `portal: "admin"` request body and generic success state, the missing-token
  reset state, password reset submitting the token and returning to
  `/admin/login` without bouncing into `/admin` from a stale cached session,
  and the in-portal confirmation dialog sending the signed-in staff email to
  the admin-portal endpoint.
- Server tests (against a throwaway test database via `TEST_MONGO_URI`):
  `TEST_MONGO_URI=<replica-set-uri> npm test -- --test-concurrency=1` ran
  **295 tests: 294 pass, 1 environment failure** (2026-12-26). The new
  `admin-controls.integration.test.ts` contract passed, as did all existing
  admin (`admin-portal`, `admin-grant`, `admin-access`), `chargeback`,
  `invoice-payment`, audit, and related suites. The single failure was
  `purchase-order.integration.test.ts` hitting the shared Atlas cluster's
  500-collection cap (`506 collections of 500`), not an assertion; after
  `npm run clean:test-dbs`, the purchase-order suite reran **5/5 pass**. CI runs
  the same full command against a fresh replica-set Mongo service. Test
  databases can be cleaned with `npm run clean:test-dbs`.
- Client build/type-check: `npm run build` — passes (2026-12-26).
- Client lint: `npm run lint` — passes (2026-12-26; 0 errors, 2 known
  react-hook-form warnings).
- Phase 1 manual browser smoke of the built `/admin` client (mocked API):
  anonymous `/admin` redirects to `/admin/login?redirectTo=...`; non-staff login
  shows the "does not have admin access" state with no admin chrome; staff
  without 2FA lands on `/admin/setup-2fa`; staff with 2FA renders the overview
  shell and businesses screen with URL filters; unknown `/admin/*` renders the
  in-shell not-found page (2026-12-25).
- Phase 2 manual browser smoke of `/admin/businesses/:tenantId` (Playwright
  against the Vite dev server, mocked API, 2026-12-26): super admin sees the
  controls card and dialogs with required/optional labels, consequence copy,
  live reason counter, required reason + exact uppercase confirmation
  validation, success and no-op toasts, immediate detail refresh, optional
  reason omitted/trimmed on the wire, and independent suspension/payments
  displays (both states visible together); a `403 ADMIN_SUPER_ADMIN_REQUIRED`
  shows the toast, refetches the session, hides the controls and shows the
  admin read-only note; mobile width has no horizontal overflow and buttons
  remain 44px tall; desktop and mobile screenshots reviewed.
- Existing-database migrations: `npm run migrate:stock-conditions` and
  `npm run migrate:carried-balances` from `server/` (both idempotent,
  `--dry-run` supported). Both dry-ran clean (0 rows) on production on
  2026-12-26.

### Recent live checks (2026-12-23 → 2026-12-24)

- **AI provider wiring:** provider endpoint/key verified reachable and
  authenticated; HTTP flow tested on a seeded trialing tenant (`PATCH
  /v1/tenant/ai` 200, `POST /v1/ai/order-draft` maps provider 402 to a clean
  502, empty text 400). Live extraction was blocked only by empty provider
  balance.
- **Upstash Vector:** `npm run reindex:vectors -- --tenant=<id> --reset`
  indexed a seeded tenant's catalogue (2 vectors).
- **Paystack renewal repair:** Ownatek's 23 Dec renewal was reconciled by
  replaying the verified Paystack event through the fixed handler —
  subscription active, period end 23 Jan 2027, code
  `SUB_ir6w2i2b9fkvex0`, payment + notification recorded once.

### Staging checks run (2026-12-15)

- **Refunds**, on a real Paystack payment: partial refund reopened the invoice as
  `partial`; an over-refund was refused with `409`; the remainder reopened it fully;
  a further refund was refused; the receipt PDF downloaded with the refund rows.
- **Chargebacks**, driven by signed `charge.dispute.*` webhooks (Paystack only opens
  disputes from its dashboard): a lost dispute reversed the payment and reopened the
  invoice; a second lost dispute paused online payments and kept the payout account;
  a replayed event changed nothing. Test data was removed afterwards.
- **Account deletion**: `DELETE /v1/auth/account` succeeded and the database kept no
  user, account, session, member, tenant, organization, customer, invoice or payment
  rows. This also confirmed the ObjectId fix; before it the call returned `401`.
- The repeatable procedure is in [`tasks/runbook-refund-dispute.md`](./tasks/runbook-refund-dispute.md).

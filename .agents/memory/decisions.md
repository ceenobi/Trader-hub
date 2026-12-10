# Decisions

Durable product and technical decisions. Append new entries at the top.
See `.agents/memory/index.md` for the format and rules.

## Invoice receipts are best-effort side effects — 2026-12-10

- **Context:** Payments were recorded server-side, but the customer got no
  proof by email and the public bill page showed no payment history.
- **Decision:** Queue a receipt email on every successful payment (Paystack
  webhook or manual/cash record) when the customer snapshot has an email, and
  show the last successful payment as a printable receipt on `/pay/:token`.
  Receipt delivery is best-effort: failures are logged and never roll back the
  recorded payment. The email reuses the public invoice link (derived token),
  not a new credential.
- **Consequences:** Customers without an email still get the printable page.
  A failed receipt is only visible in logs, so support may need to resend it
  from the invoice detail. The receipt carries the fresh balance, not the
  balance snapshot from when the payment began.

## Typography pairing — 2026-12-10

- **Context:** The client used Inter Variable for every text style; the design
  system already had a separate `--font-heading` token that just aliased it.
- **Decision:** Keep Inter Variable for body, forms, tables, and numbers, and
  use Plus Jakarta Sans Variable for `h1`–`h3` and card/dialog titles via
  `--font-heading`. Both are self-hosted with Fontsource in
  `client/src/index.css`; no runtime font request.
- **Consequences:** Headings get a warmer, slightly rounded voice that matches
  the app's rounded surfaces and green/cream palette, while dense inventory data
  stays on the more legible Inter. Switching the whole app to one family is a
  one-line `--font-sans` change. Documented in `DESIGN.md`.

## Stock transfer tracking — 2026-12-09

- **Context:** Transfers only had a status and two buttons; there was no
  history, ETA, reference, cancel, or discrepancy handling, and stock updates
  could silently no-op.
- **Decision:** Transfers get a per-tenant `TRF-####` reference, an embedded
  event timeline (requested/dispatched/received/cancelled with actor and note),
  a manual ETA and optional courier details at dispatch, and a single receive
  step that records arrived/damaged/missing counts. Damaged units credit the
  destination's damaged stock; missing units are recorded on the transfer only.
  The destination is the intended confirmer, but any tenant member can act in
  v1 because there is no per-store permission model. Cancel is allowed only
  before dispatch. Multi-step partial receiving is deferred.
- **Consequences:** `cancelled` joins the status enum. The stock adjust helper
  now reports failure honestly and heals legacy rows missing `condition`;
  `npm run migrate:stock-conditions` backfills existing databases. In-transit
  stock is deducted at dispatch, so a lost delivery shows up as a missing-count
  record rather than lingering stock.

## Customer flow Phase 1 — 2026-12-09

- **Context:** `PRD.md` describes trader customer records, bills, and a no-login
  customer payment page; none of it existed in the server.
- **Decision:** Add tenant-scoped `Customer`, `Invoice`, and `Payment` models.
  The server owns all pricing (customer profile → quantity break → optional
  negotiated override) and totals. Stock is deducted from the issuing location
  once at invoice issue (`stockAppliedAt`), and payments settle money only.
  Invoices carry an optional carried previous balance. Payments allocate to the
  oldest open invoice first and the surplus becomes customer credit. Credit
  limits block invoices unless an owner overrides with a reason. The public
  bill page is server-rendered by Express at `/pay/:token`; the token is
  HMAC-derived per invoice + version and only its hash is stored. Paystack
  checkout (card/transfer) is initialized from that page and confirmed by the
  existing signed webhook. Per-product reorder points override store thresholds.
- **Consequences:** The React app is not shipped to customers; the public page
  is small HTML. Dynamic per-bill virtual account numbers still need provider
  support. `PUBLIC_API_URL` controls shared link origins. New collections and
  indexes need the deployment index step (production `autoIndex` is off).

## Default location — 2026-12-09

- **Context:** The "Main" location was the oldest store by array position and
  could not be changed.
- **Decision:** Add a persisted `isDefault` flag to stores. It is per business,
  only the owner can set it (`PATCH /v1/stores/:storeId/default`), and it drives
  the Main badge/order, the transfer form's initial source, and stock-input
  ordering. The first store becomes the default; deleting the default promotes
  the oldest remaining store; existing tenants fall back to their oldest store
  until an owner chooses.
- **Consequences:** No migration is required, but the flag is protected by a
  partial unique index on `{ tenantId }` where `isDefault: true`; the service
  clears the old default first and retries once on a duplicate-key race. The
  general store update schema deliberately excludes `isDefault`. Production has
  `autoIndex` off, so the index must be created by the deployment index step.

## Security follow-up — 2026-12-09

- **Context:** The first hardening pass deferred six items that changed auth
  behavior, shared infrastructure, or user-facing data rights.
- **Decision:** Apply bcrypt cost 12 with rehash-on-login; revoke all stored
  sessions after a password reset; move rate-limit counters into a MongoDB
  collection (`ratelimits`, TTL-indexed, atomic upsert); add account
  export/deletion with an `Account` dashboard page; state retention in
  `PRIVACY.md` and purge unverified accounts after 30 days, never-accepted
  invites past expiry, and failed or stuck-`sending` email records older than 30
  days from the existing email cron; document `allowScripts` for
  `bcrypt`/`esbuild` but enforce the allow-list in CI with
  `npm ci --ignore-scripts` plus `npm rebuild bcrypt esbuild`; and make
  registration, resend-OTP, verification, and login-lockout responses generic.
- **Consequences:** Registration no longer creates a session. The user verifies
  the code and is signed in at that point. Owners with active team members
  cannot delete their account until the team is removed. Cloudinary assets from
  a deleted account are swept by the existing upload cron. The rate-limit store
  adds one Mongo round trip per request to `/v1`. Verification emails are capped
  at one per minute per account and "account exists" notices at one per hour. The
  export is role-scoped: removed members get only their own record, staff get no
  team/invite/billing data, and managers get no payments. A stuck `sending` email
  is reclaimed after 10 minutes. Production `autoIndex` is off, so the new user
  and invite indexes need the deployment index step; the rate-limit TTL index is
  created at runtime after the connection opens.

## Security hardening baseline — 2026-12-09

- **Context:** A `security-and-hardening` audit of the API and client found a
  misconfigured proxy setting, unignored env files, leaking 5xx messages, a
  non-crypto OTP, and logged tokens.
- **Decision:** Trust exactly one proxy hop (`app.set("trust proxy", 1)`),
  keep real env files out of git, return generic 5xx messages in production,
  generate OTPs with `crypto.randomInt`, mask token/reference/email/otp query
  values and redact auth headers in logs, authenticate before parsing the
  40 MB upload body, gate localhost CORS origins to non-production, and compare
  the cron secret in constant time.
- **Consequences:** Existing users keep their current bcrypt cost until their
  next password change. Deferred with owner approval: bcrypt cost 12 +
  rehash-on-login, session revocation after password reset, shared-store rate
  limiting, PII deletion/export, and an npm allow-scripts policy. Full report in
  `tasks/security-audit.md`.

## Agent workflow and memory — 2026-12-08

- **Context:** The project needs a repeatable multi-agent workflow instead of
  one long session.
- **Decision:** Functional agents live in `.opencode/agents/`
  (`researcher`, `planner`, `builder`, `reviewer`). Specs and memory live in
  `.agents/`, with `.agents/memory/` canonical. `builder` is usable as a primary
  agent; the other three are subagents. Read-only roles get `shell` set to
  `ask` so they can run commands like `git log` and `npm ls` after approval.
- **Consequences:** `planner` and `reviewer` pin
  `opencode/deepseek-v4.1-flash-free#max` for deeper reasoning; `researcher` and
  `builder` inherit the session model. All available models are currently free
  tier, so change the `model:` line if a stronger one appears.
  `tasks/lessons.md` is retired in favour of `.agents/memory/lessons.md`.

## Tenant-owned subscriptions — 2026-11-23

- **Context:** Subscriptions and payments were per user, but stores, products,
  and team members belong to a business.
- **Decision:** Introduce a `Tenant`; subscriptions and payments belong to the
  tenant. Roles are `owner` / `manager` / `staff`, re-read from MongoDB on each
  scoped request.
- **Consequences:** Existing data needs `npm run migrate:tenants`; legacy
  per-user unique indexes must be dropped first.

## Soft trial expiry — 2026-11-23

- **Context:** The 7-day trial takes no card and must not surprise-charge.
- **Decision:** One trial per tenant; expiry shows a soft prompt only and does
  not block writes. A later payment activates the paid plan and keeps trial
  dates as history.
- **Consequences:** Automatic trial conversion and dunning are still out of
  scope.
- **Update (2026-12-10):** product/inventory writes now pass through
  `requireActiveSubscription` (allowed: `trialing`, `active`, `non_renewing`,
  `past_due`), so an expired trial blocks those writes while reads stay open.
  The soft-prompt-only behavior still holds for the rest of the app.

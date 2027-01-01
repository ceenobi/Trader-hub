# Controller Guide — Current API Implementation

> Scope: this guide documents the server modules that are implemented today: auth,
> multi-tenant teams and invitations, stores, products, customers, invoices, uploads,
> subscriptions/Paystack, and the email queue/cron. It also records the matching client flows
> and known gaps.
> Product inventory, multi-location stock transfers, customer records, invoices with a public
> no-login payment page, sales-velocity low-stock alerts, and offline invoice capture (with
> offline cash/manual payment capture) are implemented. Card payments and online checkout still
> require a connection.

**Server:** Express 5 + TypeScript ESM. All relative imports use the `.js` extension.
**Client:** React 19 + Vite, served on port `3900` by default. `client/vite.config.ts` proxies
`/api` to `http://localhost:3800` and strips the `/api` prefix, so the client base URL
`/api/v1` reaches the server's `/v1` routes. Production builds must set `VITE_API_URL` to the
deployed API base, because the `/api` proxy only exists in the Vite dev server.

## Mount points

From `server/src/app.ts`:

| Prefix | Router | Notes |
| --- | --- | --- |
| `/health` | inline handler | No logging, session, or rate limit. |
| `/cron-email` | `routes/email.routes.ts` | Mounted before body parsers and session. |
| `/cron-subscriptions` | `routes/cron.routes.ts` | Subscription expiry sweep; mounted before body parsers and session. |
| `/cron-uploads` | `routes/upload-cron.routes.ts` | Abandoned-image sweep; mounted before body parsers and session. |
| `/cron-low-stock` | `routes/lowstock-cron.routes.ts` | Low-stock email alerts: threshold, or velocity run-out within the location's lead time; daily dedupe. |
| `/cron-notifications` | `routes/notification-cron.routes.ts` | Writes inbox history for overdue invoices, overdue in-transit transfers, overdue purchase orders, and weekly low-stock rows (deduplicated). |
| `/v1/auth` | `routes/auth.routes.ts` | Auth and user endpoints. |
| `/v1/stores` | `routes/store.routes.ts` | Location list/create/edit/delete (stores are locations). |
| `/v1/products` | `routes/product.routes.ts` | Paginated list/search (incl. archived), create, update, archive/delete/restore. |
| `/v1/transfers` | `routes/stock-transfer.routes.ts` | Three-stage stock transfers between locations. |
| `/v1/customers` | `routes/customer.routes.ts` | Customer records, balances, and credit. |
| `/v1/invoices` | `routes/invoice.routes.ts` | Invoices, payments, void, and customer links. |
| `/v1/payments` | `routes/payment.routes.ts` | Payment list with metrics, payment detail, and a PDF receipt. |
| `/v1/notifications` | `routes/notification.routes.ts` | State-derived notifications for badges and the bell. |
| `/pay` | `routes/public-invoice.routes.ts` | Public no-login invoice page and checkout start. |
| `/statement` | `routes/public-statement.routes.ts` | Public no-login customer statement of bills and balances. |
| `/workflows` | `workflows/routes.ts` | Upstash Workflow endpoints (QStash). Returns `503` when not configured. |
| `/v1/upload` | `routes/upload.routes.ts` | Cloudinary upload/delete; session, verified email, and tenant required. |
| `/v1/subscriptions` | `routes/subscription.routes.ts` | Plans, free trial, current subscription, checkout, checkout status, cancel, resume renewal, and card-update link. |
| `/v1/tenant` | `routes/tenant.routes.ts` | Business summary, members, invitations, and owner-only Tier 1 identity verification. |
| `/v1/invites` | `routes/invite.routes.ts` | Public invitation lookup and acceptance. |
| `/v1/legal` | `routes/legal.routes.ts` | Public `no-store` beta agreement status/document (no auth). |
| `/webhooks/paystack` | controller directly | Raw body is captured for signature verification. |

Global middleware order: request timestamp → `/health` → pino HTTP logger → CORS → Helmet →
session → `globalLimiter` on `/v1` → body parsers → compression → routes → 404 → error handler.

## Shared conventions

- Controllers are thin and wrapped in `tryCatchFn` from `src/libs/tryCatchFn.ts`.
- Responses use `sendSuccessResponse` / `sendErrorResponse` from
  `src/libs/response-handlers.ts`:
  - Success: `{ success: true, message, body? }`
  - Error: `{ success: false, message, details? }`
- Request bodies are validated by Zod schemas in `src/libs/validations.ts` through
  `validateFormData(schema)`. The middleware replaces `req.body` with the parsed result.
  `z.strictObject` is used for stores, products, and subscription checkout, so unknown fields
  are rejected.
- Session identity is `req.session.userId`, `req.session.role`, `req.session.tenantId`, and
  `req.session.tenantRole` (see `src/types/express.ts`). Session IDs are regenerated before
  identity is written on login and successful email verification, and the session is saved before
  the response is sent.
- Tenant-scoped routes run `verifySession` → `requireVerifiedEmail` → `requireTenant`, which
  re-reads the membership from MongoDB on every request so role changes and removals take
  effect immediately. `requireTenant` also resolves the caller's location scope into
  `req.tenant.storeIds` (`null` for the owner, otherwise the assigned store ids; a legacy
  non-owner row without `storeIds` falls back to every active location until the backfill
  runs). `requireTenantRole(...)` adds a tenant-role check; `requireAdmin(...)` is only for the
  platform role.
- Errors from services are returned as `{ success: false, status, message }` and mapped by
  controllers. Unexpected exceptions reach `appErrorHandler`.

## Auth module

Identity runs on **Better Auth 1.7** (`server/src/config/auth.ts`). Its native handler is mounted
at `/api/auth` (before `express.json`, since it reads the raw request). The app's own
`/v1/auth` routes are still the contract the client uses; their controllers call Better Auth
server APIs, so the client did not have to change.

### Collections

| Collection | Written by | Purpose |
| --- | --- | --- |
| `user` | Better Auth | Identity plus additional fields: `phone`, platform `role`, `isOnboarded`, `isSuspended`, `lastLoginAt`. |
| `account` | Better Auth | One `credential` row per user holding the bcrypt password hash. |
| `session` | Better Auth | Active sessions; `activeOrganizationId` scopes the request to a business. |
| `verification` | Better Auth | Email-verification OTPs and password-reset tokens. |
| `organization` | Better Auth | The business workspace. `_id` equals the `Tenant` `_id`. |
| `member` | Better Auth | User ↔ business membership with `role` (`owner`/`manager`/`staff`) and `status` (`active`/`removed`). |
| `invitation` | Better Auth | Team invitations. `tokenHash` is our extra field for the emailed link. |
| `tenants` | App | Business profile: name, payout account, invoice/transfer sequences. |

`_id`s are preserved from the legacy tables, so every existing foreign key
(`Store.tenantId`, `Subscription.tenant`, invoice and payment references) still points at the
same business. Reference fields inside Better Auth collections are stored as ObjectIds, as its
Mongo adapter expects.

### Sessions and cookies

- Better Auth's session cookie (`ownashop.session_token`), HTTP-only, `SameSite=Lax`, secure in
  production, 24 hours with hourly refresh. The old `_ownashop` express-session cookie and the
  `sessions` collection are no longer used.
- `verifySession` reads the cookie through `auth.api.getSession` and fills `req.auth` plus the
  compatibility `req.session` fields (`userId`, `role`).
- `requireTenant` re-reads the `member` row on every request, so role changes and removals take
  effect immediately. A `removed` member gets `403` with the "ask an owner to invite you" message.
- Sessions are revoked on logout, password reset, member removal, and account deletion.
- Login accepts an email or a phone number (the phone is resolved to its account email first).
  There is no per-account lockout any more: `strictLimiter` (per IP) and Better Auth's own rate
  limiting cover brute force. A suspended account still gets the `403` only after a correct
  password.

### POST `/v1/auth/register`

`strictLimiter` → `validateFormData(signUpSchema)`. Creates the Better Auth user (bcrypt cost 12
through the configured hash), an `organization` and `member` row with role `owner`, a `Tenant`
with the same `_id`, and sends a 6-digit OTP. It responds `201` with the same generic message for
new and existing accounts (an existing address gets a verification code or an "account exists"
email instead), so it cannot be used for enumeration. No session is created.

`signUpSchema`: name ≥ 3 chars; valid email; password ≥ 8 chars with uppercase, lowercase, digit,
and special character; phone `^\+\d{10,15}$`; optional bounded `betaAgreementVersion`
(required to match the active approved version when the beta gate is on).

### POST `/v1/auth/login`

`strictLimiter` → `validateFormData(loginSchema)`. Calls Better Auth `signInEmail`, forwards its
session cookie, and returns the same `AuthResponse` shape as before (`email`, `emailVerified`,
`isOnboarded`, `tenantId`, `tenantRole`, `membershipStatus`).

### POST `/v1/auth/verify-account?email=...`

Verifies the 6-digit OTP through the emailOTP plugin. Confirming the code marks the email verified
and signs the user in (`autoSignInAfterVerification`), and the controller forwards the cookie.

### POST `/v1/auth/resend-otp`

Sends a fresh email-verification OTP when the account is unverified. Always returns the same
generic message, whether or not the address exists.

### POST `/v1/auth/forgot-password` and `/v1/auth/reset-password?token=...`

`requestPasswordReset` stores a 1-hour token and emails
`${CLIENT_URL}/reset-password?token=...`. The reset endpoint calls Better Auth
`resetPassword`, which revokes existing sessions. Both return generic messages.

### GET `/v1/auth/me`, `/users`, `/account/export`, `DELETE /account`, `/logout`

- `me`: the authenticated user's profile joined with their `member` row and business name.
- `users`: platform-admin only (`requireAdmin`).
- `account/export`: downloads the user's business records as JSON (no-store).
- `DELETE /account`: requires the password plus `confirmation: "DELETE"`. Owners must remove
  active team members first. It deletes the business records, Better Auth rows, and sessions.
- `logout`: Better Auth `signOut`, forwarding the clearing cookie.

### Google sign-in

Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` (Google Cloud Console → OAuth
client → Web application). Register `<API origin>/api/auth/callback/google` as an
authorized redirect URI (`http://localhost:3800/api/auth/callback/google` in dev).
The provider is only registered when both values exist.

- `GET /v1/auth/providers` returns `{ google: boolean }`; the login and register
  screens show "Continue with Google" only when it is true.
- The client starts the flow with `authClient.signIn.social` from
  `client/src/lib/auth-client.ts`; Better Auth handles the callback and redirects
  back to `/dashboard` (new users are routed to onboarding by the auth middleware).
- A first Google sign-in has no registration step, so an `account.create.after`
  hook creates the organization, owner `member` row, and `Tenant` if the user
  has no membership yet. Invited or returning users are left alone.
- Same-email linking follows Better Auth's defaults: a Google account only links
  to an existing Ownashop account when both emails are verified. Otherwise the
  sign-in fails with "account not linked" instead of merging silently.
- In development the Vite proxy forwards `/api/auth` to the API without
  stripping the prefix; production must expose `/api/auth` the same way.
- While the beta agreement gate is active, the provider is not registered at
  all, `/v1/auth/providers` returns `{ google: false }`, and the auth screens
  hide Google; existing Google sessions expire naturally.

### Beta agreement gate (default off)

- **Switch:** optional `BETA_AGREEMENT_VERSION` in `server/src/config/keys.ts`.
  Unset/empty disables the gate. A non-empty value must match an immutable
  entry in `BETA_AGREEMENT_DOCUMENTS` (`server/src/libs/beta-agreement.ts`,
  shipped empty) or startup throws. No draft/placeholder legal text is in the
  repo catalog until counsel approves it.
- **Public endpoint:** `GET /v1/legal/beta-agreement` (`no-store`, no auth)
  returns `{ enabled: false }` while off, or
  `{ enabled: true, version, effectiveDate, title, sections }` while active.
  The client `/beta-agreement` page renders this exact document (loading,
  disabled, retry, and document states) and is only linked from consent rows
  when active.
- **Enforcement:** when active, registration (`POST /v1/auth/register`) and
  every `POST /v1/invites/accept` path (existing account, already-member
  short-circuit, new account) require the exact active `betaAgreementVersion`
  in the body. Missing/wrong returns `400` with
  `"Review and accept the current Beta Agreement to continue."` before any
  user/workspace creation, membership change, or invitation claim; the invite
  stays `pending`. Disabled behavior is unchanged and ignores the optional
  field.
- **Evidence:** successful acceptance stores `betaAgreementVersion` and a
  server-time `betaAgreementAcceptedAt` on the user and, for invitation joins,
  on the invitation. `claimInvite` writes invitation status, `acceptedAt`, and
  both fields atomically; `releaseInvite` unsets them on downstream failure.
  Existing-user and already-member paths update the user with the same
  timestamp; account export includes user fields and the invitation projection
  includes both fields. Duplicate unauthenticated registration does not
  overwrite existing evidence. Existing users are not retroactively prompted.
- **No bypasses:** an Express guard
  (`server/src/middlewares/beta-agreement-auth.middleware.ts`) runs before
  Better Auth. It permanently blocks all `/api/auth/organization/*` plugin
  endpoints (Ownashop manages teams, invitations, store scoping and audit
  through `/v1`; the plugin hooks also reject create/accept/invite), and with
  the gate active it rejects `POST /api/auth/sign-up/email`,
  `POST /api/auth/sign-in/email-otp`,
  `POST /api/auth/email-otp/send-verification-otp`,
  `POST /api/auth/sign-in/social` and `/api/auth/callback/*` with `403` and
  `no-store`. Internal `auth.api.*` calls from registration/invite/admin flows
  do not pass through these HTTP routes. `emailOTP` also sets
  `disableSignUp: true` so OTP sign-in can never create an account even while
  the gate is off, `organization({ allowUserToCreateOrganization: false })` is
  set, and Google OAuth is disabled server-side while active (see above).
- **Activation/rollback:** deploy with env unset (catalog can already contain
  the approved entry), enable on staging first and verify, then production
  after owner approval. Rollback is unsetting the env and restarting; accepted
  evidence stays as history. Never edit an accepted version; publish a new
  version/effective date.

### Migrating legacy data

The one-time migration copied users (keeping `_id`), credential hashes, organizations (from
tenants), members (from `tenantId`/`tenantRole`/`membershipStatus`), and invitations (from
`tenantinvites`). It has been completed and retired, together with the legacy `users`,
`tenantinvites`, and express-session `sessions` collections. The legacy documents were exported
before being dropped; if a restore is ever needed, restore them and use the copy of the script in
the migration history.

## Store module

### GET `/v1/stores`

**Controller:** `listStoresController` · **Middleware:** `verifySession` →
`requireVerifiedEmail` → `requireTenant`

Returns the tenant's stores ordered with the default location first, then by
creation date, with `_id`, `businessName`, `category`, `address`, `store`,
`lowStockThreshold`, `isDefault`, `archivedAt`, and `createdAt`. Pass
`?archived=true` to list archived locations instead of active ones. A scoped
member only sees the locations assigned to them. Tenants that
predate the flag treat their oldest active location as the default until an
owner explicitly chooses one. Used by onboarding to restore step 3/4 when local
progress is missing, such as after a failed payment or from the dashboard's
"Manage plan" link.

### PATCH `/v1/stores/:storeId/default`

**Controller:** `setDefaultStoreController` · **Middleware:** `verifySession` →
`requireVerifiedEmail` → `requireTenant` → `requireTenantRole("owner")` →
`requireActiveSubscription` → `validateParams`

Marks one location as the business default (`isDefault: true`) and clears the
flag from every other store in the tenant. Only owners can change it; managers
and staff still see the Main badge. The dashboard **Locations** list and detail
page expose it with a star action, and the transfer form starts from the default
location. Deleting the default promotes the oldest remaining location. A partial
unique index on `{ tenantId }` where `isDefault: true` enforces one default per
business (create it in the deployment index step; production has `autoIndex`
off), and the service retries once if two requests race.

### PATCH / DELETE `/v1/stores/:storeId`

**Middleware:** session → verified email → tenant → owner/manager role →
`requireActiveSubscription` → `validateParams`. `PATCH` also uses `validateFormData(updateStoreSchema)`
and accepts any subset of `businessName`, `category`, `address`, `store`, `lowStockThreshold`,
`leadTimeDays`.
`isDefault` is not accepted here; use the `/default` route.

A manager can only edit locations inside their assignment (`403` otherwise); the owner is
unrestricted. `DELETE` is owner-only and returns `409` while any product stock row, transfer,
active member, or pending invitation references the location, preventing orphaned stock or
dangling access. The dashboard **Locations** page uses these endpoints; it shows only location
fields (type, name, landmark, threshold) and inherits business fields from the first store.

### PATCH `/v1/stores/:storeId/archive`

**Middleware:** session → verified email → tenant → owner →
`requireActiveSubscription` → `validateParams` → `validateFormData(archiveStoreSchema)`

Body: `{ "archived": true }` (or `false` to restore). Archiving hides the location
from the default list and transfer/product pickers, clears its default flag (the
oldest remaining active location is promoted), and keeps all stock history.
Restoring brings it back and makes it default only if the business has none.
A location cannot be archived while active members or pending invitations are
assigned to it (`409`); reassign them first.

### POST `/v1/stores/:storeId/adjustments`

**Middleware:** session → verified email → tenant → any tenant role →
`requireActiveSubscription` → `validateParams` → `validateFormData(adjustStockSchema)`

Body: `{ productId, variantKey?, newQuantity, reason, note? }` where `reason` is
`correction`, `damaged`, `lost`, or `expired`. Sets the sellable quantity at the
location, records a `StockAdjustment`, and (for `damaged`) moves the removed units
into the damaged row. `damaged`/`lost`/`expired` can only reduce stock. The
location must be inside the caller's scope (`403` otherwise).

### POST `/v1/stores/:storeId/stocktake`

**Middleware:** same as adjustments, with `stocktakeSchema`.

Body: `{ "items": [{ "productId": "...", "variantKey": "...", "countedQuantity": 12 }] }`.
Sets each counted quantity and records an adjustment only when the count differs.
Returns `{ checked, changed }`.

### GET `/v1/stores/:storeId/activity`

Returns the latest activity entries for the location (adjustments, counts,
archive/restore, default and threshold changes, transfers in/out). `limit` is
1–100 (default 30). Entries live in the `location_activities` collection. The
location must be inside the caller's scope (`403` otherwise).

### GET `/v1/stores/:storeId/performance`

Read-only (any tenant role, for a location inside their scope). 30-day sales
performance for one location, from issued (non-void) invoices:

- `totals` (`unitsSold`, `revenueKobo`, `invoiceCount`) and `previous` for the 30 days before,
  so the client can show a delta.
- `daily`: one `{ date, unitsSold, revenueKobo }` entry per Lagos day.
- `products`: every product stocked here with `unitsSold`, `revenueKobo`, `quantity`,
  `perDay`, `daysOfStockLeft`, and `basis` (see the product sales endpoint for the basis rules).
  Sorted by units sold.
- `atRiskCount`: products here that are empty, at/under their threshold, or will run out inside
  the location's lead time.

The client renders it as the **Sales performance** section on the location page, and its
run-out column in the stock table.

### POST `/v1/stores`

**Controller:** `createStoreController` · **Middleware:** `verifySession` →
`requireVerifiedEmail` → `requireTenant` → `requireTenantRole("owner")` →
`requireActiveSubscription` → `validateFormData(createStoreSchema)`

```json
{
  "businessName": "Ada Fabrics",
  "category": ["fabrics"],
  "address": "12 Balogun Street, Lagos Island",
  "store": {
    "shop": "shop",
    "location": "Balogun Market",
    "landmark": "Beside the central gate"
  }
}
```

- `category` is a non-empty array of `fabrics`, `electronics`, `phones`, `provision`.
- `store.shop` is `shop` or `warehouse`; location and landmark are 2–120 chars.
- `lowStockThreshold` is optional (default 10, max 1,000,000). It drives the stock
  health of every product location at this store; clients that omit it keep the default.
- `leadTimeDays` is optional on update (default 7, max 365): how long a restock takes to arrive.
  The low-stock cron alerts before a location runs out within that lead time, even when it is
  above the threshold. Alert emails name each affected location by its location name and address
  (never a database id).
- The service creates the store with `owner = req.session.userId` and
  `tenantId = req.tenant.id`, and returns it. A tenant can own multiple stores (`owner` is
  indexed but not unique).
- When the owner creates the first store for a tenant, the tenant name is updated to
  `businessName`. Later stores and managers cannot rename the tenant.
- The first store in a tenant is created as the default location.
- Responds `201` with the created store document.

## Product module

### GET `/v1/products`

**Controller:** `listProductsController` · **Middleware:** `verifySession` →
`requireVerifiedEmail` → `requireTenant` →
`validateQuery(listProductsQuerySchema)` (all tenant roles).

Query parameters:

| Param | Default | Notes |
| --- | --- | --- |
| `page`, `limit` | `1`, `20` | 1-based; `limit` capped at 100. |
| `search` | — | Case-insensitive match on `name` and `category`; regex input is escaped. |
| `category`, `sellingUnit`, `storeId` | — | Exact filters; `storeId` matches a location in `stockByLocation`. |
| `minPriceKobo`, `maxPriceKobo` | — | Inclusive range on `prices.retailPriceKobo`. |
| `stockStatus` | `all` | `all`, `out`, `low`, or `healthy`. |
| `sort`, `order` | `createdAt`, `desc` | `createdAt`, `name`, `price`, or `stock`; `asc`/`desc`. |

Responds `200` with `{ items, pagination, summary }`:

- `items` add `stockStatus` plus per-location `{ storeId, quantity, status }`.
- `pagination` has `page`, `limit`, `total`, `totalPages`, `hasNext`, `hasPrev`.
- `summary` covers **all** products matching the non-stock filters: `totalProducts`,
  `outOfStock`, `lowStock`, `healthyStock`, `totalUnits`. It stays stable while paging
  or switching the stock tab.

Stock rules: a location with 0 units is `out`, at or below its store's
`lowStockThreshold` (default 10) is `low`, above it is `healthy`. A product is `out`
only when every location is out, `low` when any location needs attention, otherwise
`healthy`. Because thresholds are per store, `stockStatus` is derived in the service
from a streaming cursor rather than a Mongo predicate.

On the client, `src/features/products/api.ts` exposes `buildProductsPath`,
`getProductsQuery`, `useProducts`, `getProductQuery`, `useProduct`, `updateProduct`, and
`useUpdateProduct`, with matching types in `src/types.d.ts`. The edit hook invalidates both the
single-product and product-list queries on success.

### GET `/v1/products/:productId`

**Controller:** `getProductController` · **Middleware:** `verifySession` →
`requireVerifiedEmail` → `requireTenant` →
`validateParams(productIdParamSchema)` (all tenant roles).

The 24-character hex `productId` must belong to the caller's tenant. Malformed IDs return `400`,
unknown IDs return `404`. The body is the same product shape as a list item, plus `updatedAt`,
with the same per-store-derived `stockStatus` and per-location `status` fields. It uses the same
stock-threshold lookup as the list endpoint.

### Cost price and profit

`costPriceKobo` (optional, integer kobo up to 1,000,000,000) records what a product costs to
stock. Variants may carry their own override; the effective variant cost is the override or the
product's cost. The client computes profit per profile as the selling price minus cost, and the
margin as a share of the selling price.

- Cost and margin are **owner/manager only**. For staff, the server omits `costPriceKobo` from
  product list, detail, create, and update responses (and from variant objects), so it cannot be
  read from the API, not just hidden in the UI.
- The product form shows a **Cost and profit** section (and a per-variant cost input) only to
  those roles; the products table adds a **Profit** column with the retail profit and margin plus
  the wholesale and bulk profit.
- This is potential profit at the current cost. Per-sale profit would need the cost snapshotted
  onto each invoice line when the invoice is issued.

### GET `/v1/products/:productId/sales`

**Controller:** `getProductSalesController` · read-only, all tenant roles.

Returns what the product sold over the last 30 days (`windowDays`), built from invoice line items;
voided invoices are excluded. `daily` has one entry per day, `totals` cover all time, and `recent`
lists the five newest sales.

`velocity` turns that history into a run-out estimate, which is what the low-stock alerts use:

- `windowDays` is the history actually available: a product created last week is measured over a
  week, not 30 days.
- `basis` is `velocity` (trusted rate), `no_sales` (nothing sold in the window), or
  `too_few_sales` (under 3 units, or under a week of history — too noisy for a daily rate).
- `perDay` is units per day; `daysOfStockLeft` is `floor(quantity / perDay)`, `0` when out of stock,
  and `null` when there is no rate to divide by.
- `totalQuantity` and `byStore[]` (`storeId`, `quantity`, plus the same fields) let the client show
  the estimate per location.

The maths lives in `src/libs/sales-velocity.ts` and is unit-tested in `sales-velocity.test.ts`.
The client shows "about N days of stock left" at the top of the product's sales history, with a
per-location breakdown when the product is in more than one location.

### Product variants

Products can define up to 3 option axes (`variantAxes`, e.g. `Size` → `Small`/`Large`) with up to
10 values each and at most 50 generated combinations. Each entry in `variants` carries its own
`key`, `options`, optional `sku`, `prices`, `priceBreaks`, `stockByLocation`, and `images`.

- `POST`/`PATCH` accept either the legacy `prices` + `stockByLocation` fields or a `variants` array
  (with optional `variantAxes`). Legacy input is stored as one implicit `default` variant.
- Variant keys must match their option combination; combinations must cover the axis product
  exactly; keys, SKUs, and public IDs must be unique; every variant must include one stock row per
  tenant location.
- Product-level `prices`, `priceBreaks`, `images`, `unitPriceKobo`, `stockByLocation`,
  `quantityInStock` (new only), and `damagedQuantity` are derived summaries from the variants
  (first variant's prices/images, summed stock by condition). This keeps list filtering, sorting,
  and stock health unchanged.
- List/detail responses expose `variantAxes`, `variants`, and `hasVariants`. Each variant includes
  its own `stockStatus`. Existing variant-less products read back as one implicit `default` variant.
- Updating variants replaces the whole set; removed images are deleted from Cloudinary and new
  images are cleaned up if the write fails.

### Per-product reorder points

`reorderPoints: [{ storeId, value }]` sets a per-product, per-location low-stock threshold that
overrides the store's `lowStockThreshold` for that product. Each entry is returned on the stock row
as `reorderPoint`, and the low-stock cron uses it too. The product form's stock section has a
**Reorder** input per location (blank means "use the store threshold").

The product form has a **This product has variants** toggle. Turn it on, add option names and
comma-separated values (for example `Size: Small, Large`), generate the combinations, then fill
each variant's prices, SKU, location stock, price breaks, and photos. Legacy non-variant forms are
unchanged.

### PATCH `/v1/products/:productId`

**Controller:** `updateProductController` · **Middleware:** `verifySession` →
`requireVerifiedEmail` → `requireTenant` → `requireTenantRole("owner", "manager", "staff")` →
`validateParams(productIdParamSchema)` → `validateFormData(updateProductSchema)`.

Partial update; at least one field is required. Editable fields: `name`, `category`,
`sellingUnit`, `prices`, `priceBreaks`, `stockByLocation`, `reorderPoints`, and `images` (same
shapes as creation).

- `prices` resolves buyer-profile fallbacks again and refreshes the legacy `unitPriceKobo`.
- `stockByLocation`, when supplied, must include **every** tenant location, optionally split into
  `new`/`damaged` rows, and rebuilds `quantityInStock` and `damagedQuantity`; the legacy `storeId`
  is not changed. Each row may carry an optional `binLocation` (free-form shelf/bin code, max 40
  characters) used by the product and location views to locate stock.
- `images`, when supplied, replaces the set: ownership/uniqueness/order are rechecked, images
  attached to another product are rejected (`409`), removed images are deleted from Cloudinary,
  and new images are cleaned up if the database write fails.
- Malformed/unknown product IDs return `400`/`404`; unknown body fields return `400`.
- Responds `200` with the updated product document.

### DELETE `/v1/products/:productId`

**Middleware:** session → verified email → tenant → role → `validateParams` →
`requireActiveSubscription`.

Soft-archives by default: sets `archivedAt`, hides the product from list/search/detail, and keeps
its images. `?purge=true` permanently deletes the document and removes its Cloudinary images.
Archived products are excluded from list/detail/update. `POST /v1/products/:productId/restore`
clears `archivedAt` and returns the restored product. `GET /v1/products?archived=true` lists
archived products; the products page has a **Show archived** toggle with a Restore action. The
delete endpoint responds `200` with `{ archived }`.

### POST `/v1/products`

**Controller:** `createProductController` · **Middleware:** `verifySession` →
`requireVerifiedEmail` → `requireTenant` →
`requireTenantRole("owner", "manager", "staff")` →
`validateFormData(createProductSchema)`

```json
{
  "name": "Ankara fabric",
  "category": "Fabrics",
  "sellingUnit": "bundle",
  "prices": {
    "retailPriceKobo": 1200000,
    "semiWholesalePriceKobo": 1000000,
    "bulkImporterPriceKobo": 850000
  },
  "priceBreaks": [
    { "minimumQuantity": 6, "unitPriceKobo": 800000 }
  ],
  "stockByLocation": [
    { "storeId": "507f1f77bcf86cd799439011", "quantity": 40, "condition": "new", "binLocation": "A3" },
    { "storeId": "507f1f77bcf86cd799439011", "quantity": 3, "condition": "damaged" },
    { "storeId": "507f1f77bcf86cd799439012", "quantity": 0 }
  ],
  "images": [
    {
      "url": "https://res.cloudinary.com/.../ownashop/products/<tenant>/<draftId>/0.jpg",
      "publicId": "ownashop/products/<tenant>/<draftId>/0",
      "position": 0
    }
  ]
}
```

- `category` is a required user-entered label. `sellingUnit` is one of `piece`, `bundle`,
  `carton`, `pack`, `yard`, `bag` — it describes what one price buys.
- `prices.retailPriceKobo` is required. Semi-wholesale and bulk-importer prices are optional;
  when omitted, the service stores the retail price for those profiles. Prices are integer kobo
  (₦1 = 100 kobo), capped at ₦10m. The client collects naira and converts with
  `Math.round(naira * 100)` before posting. The server sets `currency: "NGN"`.
- `priceBreaks` is an optional global quantity schedule. A break's `unitPriceKobo` takes
  precedence over the buyer-profile price when the purchased quantity reaches
  `minimumQuantity`. Thresholds must be distinct and start at 2 or more units.
- `stockByLocation` must include every current tenant location. A location may have one `new` row
  and one `damaged` row (`condition` defaults to `new` when omitted); duplicate `(storeId, condition)`
  pairs or foreign locations are rejected. `binLocation` is an optional free-form shelf/bin code
  (max 40 characters) on any row; list/detail responses return it on the collapsed location row.
  The server stores one row per location/condition and
  keeps legacy `storeId` / `quantityInStock` fields as the first location and **sellable (new)**
  total. `damagedQuantity` is a separate product-level summary.
- List/detail responses collapse stock to one row per store:
  `{ storeId, quantity, damagedQuantity, status }`, where `quantity` and stock health use only
  `new` units. Damaged units never trigger or hide a low-stock warning.

The product detail page shows `X new · Y damaged in total` in the Stock by location header, a
per-location damaged chip, and a Variants section (when present) with axis chips plus each
variant's photo, SKU, price, stock-status badge, and new/damaged totals. Progress bars still use
sellable stock only.

The product form also edits both quantities: each location (and each variant) has separate **New**
and **Damaged** inputs, and saves them as two stock rows per store when damaged is non-zero, so
editing no longer clears damaged counts.

- `images` is optional, at most 5 entries, each with an HTTPS URL, a Cloudinary `publicId` in
  `ownashop/products/<tenantId>/<draftId>/<index>` form, and an integer `position` from 0 to 4.
  Raw base64 is no longer accepted here — upload first via `/v1/upload`.
- The service confirms the submitted locations match the caller's tenant locations; incomplete,
  duplicate, or foreign locations are rejected with `400`. The created product carries the same
  `tenantId`.
- Every `publicId` must be inside the caller's tenant folder (`400` otherwise), positions must be
  contiguous from 0, and IDs already attached to another product are rejected (`409`).
- If product creation fails after upload, the service deletes the uploaded images.
- Responds `201` with the product document, including resolved profile prices, per-location
  stock, and the ordered `images` array. The first image is the cover.
- No product list/update/delete, stock adjustment, or low-stock logic exists.

## Notifications and badges

`GET /v1/notifications` (session, verified email, tenant; any role) derives the list from the
business's **current state** instead of storing an event feed:

- **stock** (`products`): products out of stock or at/under a location threshold or reorder point.
- **transfers**: transfers in `requested` or `in_transit` that need dispatch or receiving.
- **invoices**: unpaid invoices past their due date (`sent`/`partial`, balance > 0).
- **settings**: subscription `past_due`/`expired`, or a trial ending within 3 days.

Each item is `{ id, navKey, title, description, href, count, tone }`, where `navKey` is the nav
destination the badge belongs to. Because it is derived, it cannot go stale.

### Stored inbox

`Notification` rows (`notifications` collection) add history and unread state on top:

- Tenant-scoped, with `readBy` and `dismissedBy` arrays instead of one row per user (`read` is
  computed for the caller). `audience` is `all` or `owner`, so billing items never reach staff or
  managers. `dedupeKey` has a partial unique index: a replayed event cannot create a second row.
  Retention is 90 days, and rows are removed with the business.
- Producers are best-effort: invoice payments (manual and Paystack webhook), accepted team
  invitations, transfer dispatch/receipt/cancellation, and subscription payment success or
  failure. A notification failure never fails the action.
- `GET /v1/notifications/inbox` (`page`, `limit`, `unread`) returns items plus `unreadCount`,
  filtered by audience, dismissal, and the caller's muted categories.
- `PATCH /v1/notifications/:notificationId/read` and `PATCH /v1/notifications/read-all` mark
  them read. `DELETE /v1/notifications/:notificationId` and `POST /v1/notifications/dismiss-all`
  hide them for the caller only.
- `GET`/`PATCH /v1/notifications/preferences` store the caller's muted categories (`payments`,
  `transfers`, `team`, `stock`, `invoices`). Muting hides history and unread counts, never the
  attention badge.

`GET /cron-notifications` (cron secret) turns continuous states into history: one row per overdue
invoice, one per in-transit transfer whose expected arrival has passed, and one per low-stock
product per ISO week, all deduplicated.

### Live updates (SSE)

`GET /v1/notifications/stream` (session, verified email, tenant) is a server-sent events stream:

- Frames are content-free: `event: notifications` with `data: {}` when a notification row is
  inserted, and `event: revoked` when the membership or session disappears. The client
  refetches through the filtered endpoints, so audience, dismissal, and mute rules can never
  leak through the stream.
- One MongoDB change stream per server process fans out to local connections
  (`libs/notification-stream.ts`); it starts lazily on the first subscriber, resumes from its
  token, and reconnects after errors. Atlas is a replica set, which change streams require.
  Because each instance watches the database rather than an in-process emitter, a notification
  written by any instance reaches subscribers on all instances; an integration test proves this
  with a write on a separate connection (`tests/notification-stream.integration.test.ts`).
- Heartbeat comment every 25s; the session and membership are re-checked every 5 minutes and
  the stream is closed if either is gone.
- The client hook (`features/notifications/use-notification-stream.ts`) lives in the dashboard
  layout and invalidates the notification queries on each event. Polling every 60s stays as the
  fallback when the stream is down.
- SSE needs a long-running server (Render/Railway/Fly). It cannot run on serverless functions
  with short timeouts.

On the client:

- `features/notifications/api.ts` caches the derived list for 60 seconds and the inbox for 30,
  polling each minute and refetching on focus. Product, stock, transfer, invoice, and subscription
  mutations invalidate them.
- `lib/notifications.ts` maps a path to a `navKey` and sums the outstanding count.
- `components/ui/nav-badge.tsx` renders the count in the sidebar and drawer (a dot when the
  sidebar is collapsed).
- `features/notifications/notifications-dialog.tsx` is the bell: "Needs attention" (derived) and
  "Recent" (stored, paginated with Load more), mark-all-read, clear-all, per-item dismiss, and
  mute settings.

Notifications and badges are related but not the same: a notification is one item (derived
attention or a stored event); a badge is the outstanding count shown on a destination. Only the
derived items feed badges.

## Stock transfers

`GET /v1/transfers` lists transfers for the tenant. `POST /v1/transfers` creates one with
`productId`, optional `variantKey`, `fromStoreId`, `toStoreId`, `quantity`, and `condition`
(`new`/`damaged`). Source and destination must differ and belong to the tenant.

- `PATCH /v1/transfers/:transferId/in-transit` deducts quantity from the source immediately and
  moves the transfer to `in_transit`.
- `PATCH /v1/transfers/:transferId/received` adds quantity at the destination and marks it
  `received`.
- Both transitions are conditional on the current status, so a transfer cannot be sent or received
  twice. Product-level `quantityInStock`/`damagedQuantity` summaries are recalculated after each.
- All write routes require an active subscription; reads do not.
- `GET /v1/transfers/:transferId` includes `fromBinLocation` when the product (or variant) has
  a shelf/bin code at the source location. While a transfer is still `requested`, its detail
  page shows a **Pick before dispatch** checklist with the shelf code and quantity.
- `GET /v1/transfers/suggestions` is a read-only rebalance hint. For each product it estimates
  stock per location from the last 30 days of issued invoices, and pairs a location that will run
  out inside its lead time with a location holding spare stock above its threshold. Each suggestion
  has the product, `from`/`to` (location name, current quantity; the destination's days left and
  lead time), and `suggestedQuantity`. Suggestions for one source never promise the same units
  twice, and are capped at 6, most urgent first. The client shows them as **Rebalance stock** on the
  transfers page, linking to a prefilled move-stock form.
- Client page: `/dashboard/transfers`. The detail page's "Move stock" button and the sidebar link
  route there.

## Supplier and purchase order module

Suppliers are the wholesalers and distributors a trader buys stock from; purchase orders record
what was ordered, from whom, and receive the goods into a location.

- `Supplier` (`/v1/suppliers`): all routes require a session, verified email, and a tenant.
  - `GET /` lists suppliers with `search` (name, phone, email), `status`
    (`all`/`active`/`inactive`), `page`, `limit`. Each row includes `openOrderCount` and
    `lastOrderAt` aggregated from the tenant's open purchase orders.
  - `POST /` (owner/manager/staff, active subscription) adds a supplier: `name` and `phone`
    required; `email`, `address`, `notes` optional. A duplicate active phone number in the
    tenant returns `409`.
  - `GET /:supplierId` returns the supplier plus its latest purchase orders.
  - `PATCH /:supplierId` (owner/manager/staff, active subscription) updates the same fields and
    accepts `isActive` to reactivate or deactivate.
  - `DELETE /:supplierId` (owner/manager, active subscription) soft-deactivates the supplier.
    It returns `409` while the supplier has any open purchase order (`draft`, `ordered`,
    `partially_received`), so outstanding orders are not orphaned.
- `PurchaseOrder` (`/v1/purchase-orders`): reads require a session, verified email, and a tenant;
  writes also require an active subscription.
  - Statuses: `draft` → `ordered` → `partially_received` → `received`, or `cancelled`.
    References are zero-padded per tenant (`PO-0001`) via `tenant.purchaseOrderSequence`.
  - `POST /` (owner/manager/staff) creates a draft or ordered order (`status: "draft"|"ordered"`):
    `supplierId`, `storeId` (delivery location), `items` (`productId`, optional `variantKey`,
    `quantity`, optional `unitCostKobo`), optional `expectedAt` and `note`. Each line snapshots
    product name, variant SKU, and unit cost (explicit cost, else the variant override, else the
    product cost); totals are computed on the server. A variant product line without `variantKey`
    uses the product's first variant; an unknown `variantKey` returns `400`.
  - `GET /` lists orders (`search` by reference/supplier, `status`, `supplierId`, pagination) with
    ordered/received unit counts.
  - `GET /suggestions` returns up to 12 product/location restock suggestions, most urgent first
    (out of stock, then running out before the location's lead time, then at/below the reorder
    point). Suggested quantity covers the lead time plus 14 days from recent sales velocity, or
    twice the low-stock threshold when there is not enough sales history; units still expected on
    open (`ordered` / `partially_received`) purchase orders for that product and location are
    subtracted. Each row carries the last supplier and unit cost seen on a non-cancelled order.
  - `GET /:purchaseOrderId` returns the order with each line's `receivedQuantity`,
    `returnedQuantity`, `returnableQuantity`, `cancelledQuantity`, and `remainingQuantity`
    (`quantity - received - cancelled`), current `binLocation` at the delivery location, and
    `progress` (`ordered`, `received`, `percent`).
  - `PATCH /:purchaseOrderId` (owner/manager/staff) edits a `draft` order only; non-draft orders
    return `409`.
  - `POST /:purchaseOrderId/order` (owner/manager) marks a draft as ordered.
  - `POST /:purchaseOrderId/receive` (owner/manager/staff) records received quantities as
    `{ items: [{ index, quantity }], note? }`, where `index` is the order line index. It allows
    partial receipts, rejects over-receiving, cancelled quantities, or fully received lines, adds
    the units to the delivery location's `new` stock row (variant rows for variant products),
    writes a `StockAdjustment` with reason `restock`, logs a location activity of type `receipt`,
    rebuilds product summaries, and bumps the `products` cache generation. Status becomes
    `partially_received` or `received`.
  - `POST /:purchaseOrderId/return` (owner/manager) returns received units to the supplier as
    `{ items: [{ index, quantity }], reason? }`. Returns are capped by received-but-not-yet-returned
    units and by current sellable stock at the delivery location (checked across all lines before
    anything moves, so a return is all-or-nothing). It decrements the delivery location's `new`
    stock (variant rows for variant products), writes a `StockAdjustment` with reason
    `supplier_return`, logs a `supplier_return` location activity, rebuilds product summaries,
    bumps the `products` cache generation, and records `purchase_order_returned` in the audit log.
    The order status is unchanged (received stock can still be returned after cancellation).
  - `POST /:purchaseOrderId/cancel` (owner/manager) accepts an optional `reason` and optional
    `items: [{ index, quantity }]`. Without `items` it cancels every remaining (unreceived) unit
    and closes the order as `cancelled`; with `items` it cancels only those quantities, keeping
    the order `ordered`/`partially_received` while anything is still expected and moving to
    `cancelled` once nothing remains. Drafts are cancelled in full (passing `items` returns
    `400`). Received stock is never touched; fully received orders return `409`.
  - Client pages: `/dashboard/suppliers`, `/dashboard/purchase-orders`,
    `/dashboard/purchase-orders/new`, and `/dashboard/purchase-orders/:purchaseOrderId`. The
    sidebar has a **Buy** group with Suppliers and Purchase orders. The detail page lets owners
    and managers mark ordered, cancel the remaining quantities (defaulting to the full remainder),
    and return received stock to the supplier, and any allowed role receive stock (partial
    quantities default to the remaining amount). Each line shows ordered, received, returned, and
    remaining units plus cancelled/returnable counts. Receiving and returning invalidate products
    and location activity.
  - The purchase orders page shows restock suggestions with a "Create purchase order" link that
    prefills the new-order form (`productId`, `storeId`, `quantity`, and `supplierId`/`unitCost`
    when known). Open purchase order detail pages have a "Send order on WhatsApp" link with the
    line items, total, delivery location, expected date, and note.
  - `runNotificationCron` (`/cron-notifications`) writes one `purchase_order_overdue` inbox row
    (stock category, dedupe key `purchase_order_overdue:<id>`) for each `ordered` or
    `partially_received` purchase order past `expectedAt`.
  - Not implemented yet: automated supplier emails/SMS, carrier/tracking details, and variant-level
    restock suggestions.

## Customer module

Mounted at `/v1/customers`. All routes require a session, verified email, and a tenant; writes
also require an active subscription and any tenant role.

- `GET /` lists active customers with `search` (name, phone, email), `page`, and `limit`. Each row
  includes `balanceKobo` and `openInvoices` aggregated from open invoices.
- `POST /` adds a customer: `name` and `phone` are required; `email`, `notes`,
  `priceProfile` (`retail`/`semiWholesale`/`bulkImporter`), and `creditLimitKobo` are optional.
  A duplicate active phone number in the tenant returns `409`.
- `GET /:customerId` returns the customer, their latest invoices, and `statementUrl` (a
  shareable no-login statement link; see below).
- `PATCH /:customerId` updates the same fields.
- `POST /:customerId/statement-link/rotate` (owner/manager) bumps `statementTokenVersion` and
  returns a fresh `statementUrl`; the previous statement link stops working.
- `DELETE /:customerId` soft-deletes (`isActive: false`). It returns `409` while the customer has
  open invoices, so debt cannot be lost.
- Client pages: `/dashboard/customers`, `/dashboard/customers/add`, and
  `/dashboard/customers/:customerId`.

## Invoice module

Mounted at `/v1/invoices`. Customer-facing money records; the server owns all pricing and totals.

- `POST /` creates and immediately issues an invoice: `customerId`, `storeId` (where stock
  leaves), `items` (`productId`, optional `variantKey`, `quantity`, optional negotiated
  `unitPriceKobo`), optional `discountKobo`, `carryPreviousBalance`, `dueDate`, `note`,
  `overrideCreditLimit`/`overrideReason`, and an optional client-generated `idempotencyKey`.
  - Prices come from the customer's profile, then the highest qualifying quantity break. A
    negotiated price is stored beside the catalogue price and marks `priceOverriddenBy`.
  - Stock is deducted from the location once, at issue (`stockAppliedAt`), from the variant stock
    rows; product summaries are rebuilt. The request fails if any line lacks stock.
  - `idempotencyKey` (unique sparse index on `Invoice`) makes offline replay safe: repeating the
    same key returns the original invoice, token, and pay link with `200` before stock, credit,
    numbering, or side effects run. A duplicate-key race after stock deduction restores the
    deducted stock and returns the original invoice.
  - `carryPreviousBalance` consolidates the customer's open balance into this bill: inside the
    issue transaction, every older `sent`/`partial` bill with a balance is closed as
    `carried` (its remaining balance moves to `carriedOutKobo`, its `balanceKobo` becomes `0`),
    the sum becomes this bill's `carriedBalanceKobo` and `carriedFrom` records
    `{ invoiceId, amountKobo }` per source. Debt therefore lives on exactly one open bill and
    is counted once in customer balances, aging, invoice summaries, the statement, and CSV
    exports (`totalKobo - carriedBalanceKobo`). Carried source bills have their pending
    reminder workflow cancelled after commit. Credit-limit checks still treat the carry as a
    move, not new debt.
  - A customer `creditLimitKobo` blocks the invoice with `409`; owners can override with a reason.
  - Returns the invoice plus the plaintext `token` and `payUrl`. Only the token hash is stored.
  - When the customer has an email, the invoice email (items total, balance, due date, pay link) is queued automatically through the existing email queue. A queue failure never fails the invoice.
- `GET /` lists invoices (`search`, `customerId`, `status`, pagination).
- `GET /:invoiceId` returns the invoice, recent payments, the regenerated pay link, and a
  `pickList` (`storeId`, location name, and shelf-ordered items with `productId`, `variantKey`,
  `name`, `sku`, `quantity`, `binLocation`). Duplicate lines for the same product/variant are
  merged; the bin comes from the product or variant stock row at the invoice's location.
  The invoice detail page shows a **Pick list** card: tick items off as they are collected
  (saved per invoice in this browser's localStorage), filter by name/SKU/shelf, or scan a
  variant SKU and press Enter to tick it off. Void invoices hide the card.
- `POST /:invoiceId/payments` records cash/manual money (`amountKobo`, `method`, `note`).
  It settles the customer's oldest open invoices first; any surplus becomes customer credit.
  A carried bill is closed and never allocated to; its balance is paid on the newer bill that
  carried it. A payment on an old bill is allocated by `invoiceBalanceKobo` (total less paid
  and less carried out), so refunding/reversing it reopens only the part actually paid there.
  A successful payment (webhook or manual) queues a receipt email to the customer when they
  have an email address.
- Each invoice line snapshots `costUnitPriceKobo` when the invoice is issued (variant override or
  product cost). Later cost changes do not rewrite issued invoices. `serializeInvoice` includes
  the line cost and profit, plus the invoice's `profitKobo`, only when the caller is an owner or
  manager; the default is to omit them, so staff, customer, and email responses never carry cost.
  The invoice detail page shows the line profit and "Profit on this bill".
- `POST /:invoiceId/void` cancels an unpaid invoice and restores its stock. A `carried` bill,
  or an older bill with `carriedOutKobo > 0` (for example one reopened by a refund), cannot be
  voided directly (`409`); cancel the newer bill that carries its balance instead. Voiding an
  unpaid bill with `carriedFrom` restores each source bill's `carriedOutKobo`, balance, status,
  and adds a `carried_back` event so no debt disappears. The status check and stock restoration
  run inside the same transaction as the void, so a concurrent payment or carry cannot be
  overwritten and a failed transaction never returns stock.
- `POST /:invoiceId/rotate-token` invalidates the old customer link and returns a new one.
- Client pages: `/dashboard/invoices`, `/dashboard/invoices/new`,
  `/dashboard/invoices/:invoiceId`.
- Offline capture: while signed in, the client keeps a per-user catalogue snapshot (customers,
  locations, products) and an invoice outbox in IndexedDB (`ownashop-offline`). With no
  connection, `/dashboard/invoices/new` builds an invoice from that snapshot and saves it to the
  outbox; an online submit that loses its response (`status === 0`) queues the same payload and
  idempotency key. The dashboard replays pending invoices on mount, on `online`, and on demand,
  before replaying queued cash/manual payments. Network, auth (`401`), timeout, rate-limit, and
  `5xx` failures stay pending; other `4xx` answers (stock shortfall, credit limit, validation,
  lapsed subscription) mark the invoice "Needs attention" with the server message and the
  invoices page shows it under "Saved on this phone" with a resolve dialog to adjust quantities,
  retry, or discard; discarding asks for confirmation. The outbox and cached catalogue are read
  from device storage even while offline, and saving an invoice marks the outbox stale so the
  list shows it immediately. Cash/manual payments are queued in
  `ownashop.pending-payments.v1`; a payment the server rejects (for example on a voided bill)
  stays on the invoice page with the server's reason and explicit Try again / Discard actions
  (discard asks first), while network, auth and transient server failures leave it pending for
  automatic retry. Device data (IndexedDB catalogue/outbox, the active-user marker, and
  `ownashop.pending-payments.v1`) is cleared on logout, account deletion, and when another user
  signs in on the same device. This is the final beta offline scope: it deliberately does **not**
  cache the server invoice list or invoice details, use TanStack Query persistence, or support
  offline card/online checkout. Playwright smoke tests cover offline invoice capture and sync,
  resolving a stock conflict, and the discard confirmation.

### Public invoice page
`GET /pay/:token` (no session) serves a small server-rendered HTML bill: business logo and
name, location, items, totals, previous balance, balance, the trader's WhatsApp contact, and a
pay button. After a payment it also shows the last payment (amount, date, reference) as a printable
receipt. `POST /pay/:token/pay` creates a pending payment and returns a small "Continue to
payment" page that opens Paystack checkout (card or bank transfer) via a link/meta refresh - a
redirect from the form POST would be blocked by `form-action` CSP. A bill whose balance was
carried onto a newer bill shows a "Carried forward" chip/row and a notice to ask the trader
for the latest bill, with no pay option; a newer bill that absorbed an older balance shows a
"Previous balance" row. The page is rate-limited (120 requests / 15 minutes per key) and is
not part of the React client.

`PUBLIC_API_URL` is the origin used in shared links (defaults to `http://localhost:PORT`).

Paystack `charge.success` webhooks for invoice references are applied by
`processInvoicePaymentEvent` after the subscription handler. Amount and currency must match the
checkout. The claim, invoice credits and success flip run in one MongoDB transaction through
`runInTransaction` (`libs/transaction.ts`), so overlapping or repeated deliveries either see a
non-pending payment and do nothing or roll back cleanly on a crash; a `claimToken`/`claimExpiresAt`
lease remains as a second guard and is cleared inside the same transaction. Recording manual and
offline payments, refunds, lost chargebacks and subscription activation use the same helper:
every multi-document money write reads fresh inside its session, and emails, notifications,
audit rows, analytics, cache bumps and workflow calls run only after the commit. Transactions need
a replica set (Atlas and CI are replica sets); a local standalone `mongod` falls back to running
the same work without transaction atomicity and logs one warning.

### Public customer statement
`GET /statement/:customerId/:token` (no session) serves a server-rendered account statement
for one customer: business header and WhatsApp contact, customer name, total billed, paid,
outstanding, any credit on account, and the issued bills newest first (status chip, total,
amount still due, due date, and a "View bill" link to `/pay/:token` for open bills). Drafts
and voided bills are excluded from the list and totals; the list shows the latest 100 with a
note when there are more. Carried-forward bills stay in the list as `carried` (chip "Carried
forward", no pay link, showing the moved amount) and `billedKobo` sums
`totalKobo - carriedBalanceKobo`, so a balance carried into a newer bill is shown once rather
than twice; newer bills note "incl. ₦X previous". The token is an HMAC capability token checked against the customer's
`statementTokenVersion` (constant-time compare), so no token hash is stored and no backfill is
needed; bumping that version revokes older links, and a removed (`isActive: false`) customer
returns 404. The page is rate-limited like the public bill, sent with `Cache-Control: no-store`,
and is not part of the React client. On the dashboard customer detail page, "Statement" opens
a pre-filled WhatsApp message to the customer's number, the adjacent buttons copy the link and
reset it (`POST /v1/customers/:customerId/statement-link/rotate`, owner/manager).


## Payment module

Mounted at `/v1/payments`. Session, verified email, and tenant required; reads only.

- `GET /` lists payments (newest first) with `search` (reference, invoice number,
  customer name/phone/email), `status` (`pending`/`succeeded`/`failed`), `provider`
  (`paystack`/`cash`/`manual`), `from`/`to` (created date), and pagination. Each row includes the
  invoice number/status/balance and customer name/phone plus who recorded it.
- The same response carries `summary`: `todayKobo`/`todayCount` (succeeded payments since Lagos
  midnight), `monthKobo`, `totalKobo`, `succeededCount`, `pendingCount`, and `failedCount`.
  These cover the whole tenant, not the filtered page.
- `GET /summary?range=today|week|month` (default `today`) powers the dashboard period switch. It
  returns the selected window plus its comparable previous window:
  - `rangeKobo`/`rangeCount` and `previousKobo` (same elapsed length as the current window, so
    "today" compares with yesterday up to the same clock time).
  - `byProvider` (`paystack`/`cash`/`manual`) for the window.
  - `series`: `{ key, label, amountKobo }` buckets - eight 3-hour slots for today, Monday-Sunday
    for a week, and calendar weeks (`1–7` … `29–31`) for a month. `currentKey` marks the bucket
    holding "now" so the client can highlight it.
  - Buckets follow the Lagos calendar (fixed `Africa/Lagos` offset, no DST) rather than UTC, and
    the week starts on Monday.
- `GET /:paymentId` returns the payment plus its business, invoice, and receipt actions:
  `receipt.pdfUrl`, `receipt.publicInvoiceUrl`, `receipt.shareText`, and `receipt.whatsappUrl`.
- `GET /:paymentId/receipt.pdf` streams an A5 PDF receipt (pdfkit) with the business header,
  amount, reference, invoice, customer, method, date, and remaining invoice balance. Amounts use
  `NGN` because the built-in PDF fonts have no naira glyph.
- Client pages: `/dashboard/payments` (metric cards, search/status/method/date filters, table on
  wider screens, cards on phones, URL-backed pagination) and `/dashboard/payments/:paymentId`
  (all payment facts plus copy link, WhatsApp share, and PDF download).
- The dashboard (`/dashboard`) keeps the selected period in the URL as `?range=today|week|month`
  (default `today`, omitted from the URL) and renders the greeting switch with `SegmentedControl`
  (Base UI toggle group). Sales hero, trend chart, and the payment-method split all read
  `/v1/payments/summary`; balances such as "Money owed to you" and "Paid so far" stay
  period-independent.

## Workflow module

Durable, multi-day sequences run on Upstash Workflow (QStash). They orchestrate; email delivery
still goes through the existing email queue and templates.

Mounted at `/workflows` (`workflows/routes.ts`), served with `@upstash/workflow/express`:

| Endpoint | Started by | What it does |
| --- | --- | --- |
| `POST /workflows/trial-lifecycle` | `startTenantTrial` | Reminds the owner 2 days before the trial ends, then closes the trial at the end date. |
| `POST /workflows/payment-dunning` | `subscription.payment_failed` webhook | Reminds on days 1, 3, and 5 while the plan is `past_due`. |
| `POST /workflows/invoice-reminders` | Invoice issue | Reminds the customer on days 3 and 7 while the bill is open. |

- Runs are singletons named per entity (`trial-<tenantId>`, `dunning-<subscriptionId>`,
  `invoice-reminder-<invoiceId>`). The returned run ids are stored on `Subscription`/`Invoice`, so a
  successful payment cancels the matching run.
- Trial-ending, trial-ended, and dunning emails link the owner to
  `/dashboard/settings/billing` (onboarded owners are redirected away from `/onboarding`).
- Every step re-reads the database, so a payment or a manual change always wins over a queued
  email. A step that finds nothing to do returns `skipped`.
- The routes are only usable when configured; otherwise `/workflows` responds `503` and triggers
  are skipped with a debug log. Configure `QSTASH_TOKEN`, `QSTASH_CURRENT_SIGNING_KEY`,
  `QSTASH_NEXT_SIGNING_KEY`, and `PUBLIC_API_URL` (the origin QStash calls back to).
- Local development: set `QSTASH_DEV=true`; the SDK starts the QStash dev server and verifies
  signatures with its dev keys, so no credentials are needed. `PUBLIC_API_URL` should still point
  at the local server.
- The cron endpoints (`/cron-email`, `/cron-subscriptions`, `/cron-uploads`, `/cron-low-stock`,
  `/cron-notifications`) are unchanged and can be scheduled externally.

## Upload module
Mounted at `/v1/upload`. Routes use `customRateLimiter(5)` (5 requests per 15 minutes) and a
40 MB JSON/form limit (five 5 MB images become roughly 35 MB as base64).

### POST `/v1/upload`

```json
{
  "draftId": "9f3c1a7bd2e4",
  "files": ["data:image/png;base64,...", "data:image/jpeg;base64,..."]
}
```

`draftId` is an 8–64 character client-generated upload-session ID. From 1 to 5 files are
accepted; each must be a JPEG, PNG, or WebP data URL of at most 5 MB. The `folder` is **not**
accepted from the client: assets go to `ownashop/products/<tenantId>` with public IDs
`<draftId>/<index>`. Files are uploaded in parallel; if any fails, successful uploads are
removed and the endpoint returns `502`.

Responds `200` with an array of `{ url, publicId, position, srcSet, thumbnailUrl }` — pass these
to `POST /v1/products`.

`url` is an optimized delivery URL built from the stored `publicId` with `f_auto/q_auto`, not the
raw upload response. `srcSet` contains scaled widths 480/800/1200/1600 (with the same auto
format/quality), and `thumbnailUrl` is a 112×112 `c_fill,g_auto` crop for a 56px slot at 2×
density. The product list thumbnail uses `thumbnailUrl`; the product detail hero uses `srcSet`
with `sizes="(min-width: 1024px) 50vw, 100vw"`. Older images without these optional fields fall
back to `url`.

### DELETE `/v1/upload/delete`

```json
{ "mediaIds": ["ownashop/products/<tenantId>/<draftId>/0"] }
```

Only public IDs inside the caller's tenant folder are deleted; others are reported as
`{ publicId, deleted: false }` without touching Cloudinary. Returns `{ publicId, deleted }` per item.

> Both routes run `verifySession` → `requireVerifiedEmail` → `requireTenant` before the rate
> limiter. Anonymous and removed members cannot use Cloudinary through this API.

## Subscription module

Mounted at `/v1/subscriptions`, with the webhook mounted separately.

### Plans

`GET /v1/subscriptions/plans` is public. Amounts are stored in kobo and returned in naira:

| `planId` | Label | Amount | Period |
| --- | --- | --- | --- |
| `monthly` | Monthly | ₦5,000 | 1 month |
| `six-months` | Every 6 months | ₦27,000 | 6 months |
| `annual` | Yearly | ₦48,000 | 12 months (`20% off`) |

Response body is an array of
`{ id, name, amount, currency, billingPeriod, savings? }`.

### 7-day free trial

`POST /v1/subscriptions/trial` (body `{ "planId": "monthly" }`, owner-only) starts a
no-card trial. It requires a store, rejects a second trial, and upserts the tenant
subscription as `trialing` with `trialStartedAt`, `trialEndsAt = now + 7 days` (UTC), the
selected `planId`, and `willRenew: false`. It marks the user onboarded, clears any stale
pending payments, and makes **no Paystack call** — nothing is charged and no card is stored.
Upgrading later through checkout activates the paid subscription while keeping the trial
dates as history. Abandoning a checkout started during a trial does not cancel the trial.

`GET /v1/subscriptions/current` returns
`{ status, planId?, trialStartedAt?, trialEndsAt?, currentPeriodEnd?, willRenew, cancelledAt?, canUpdateCard }`
for the tenant, where `status` can be `none`, `pending`, `trialing`, `active`, `past_due`,
`non_renewing`, or `expired`. A trial past its end date is lazily marked `expired` on read, and
so is a paid period past `currentPeriodEnd`. Subscription-gated writes (products, stores,
customers, invoices, payment recording, transfers, suppliers, purchase orders) return `403`
through `requireActiveSubscription` when the plan is `expired` or `none`; reads stay open so
expired tenants can view their data. `cancelledAt` is set when the owner cancels a trial or paid
renewal (or Paystack reports the subscription disabled) and cleared when a payment activates a
plan or a renewal is resumed. `canUpdateCard` is true only for `active`/`past_due` plans that
have a Paystack subscription code.

### GET `/v1/subscriptions/payments`

**Middleware:** session → verified email → tenant

Returns up to 50 subscription payments for the business (plan, reference, amount in kobo, currency, status, paid date, period end) for the billing-history list.

### POST `/v1/subscriptions/cancel`

**Middleware:** session → verified email → tenant → owner

Stops the renewal. For a paid Paystack subscription it disables the provider subscription first; if the provider call fails nothing changes locally and it returns `502`, so a cancel is never promised while Paystack could still charge. On success `willRenew` becomes false, `cancelledAt` is set, and the status becomes `non_renewing` (or `expired` if the paid period already ended). Access continues until `currentPeriodEnd`. Trials stop their reminder workflow, record `cancelledAt`, and run to their end date; trial reminder/closure logic also skips subscriptions with `cancelledAt`. Cancelling twice is an idempotent success. No refund is issued. A paid cancellation can be undone with `/resume` before the period ends; after it ends, choosing a plan is how a business continues.

### POST `/v1/subscriptions/resume`

**Middleware:** session → verified email → tenant → owner

Undoes a paid cancellation while `currentPeriodEnd` is still in the future. It re-enables the
provider subscription through Paystack (`enableSubscription`, which reads the subscription's
email token the same way `disableSubscription` does) before changing local state. If Paystack
fails nothing changes locally and it returns `502`. On success the status returns to `active`,
`willRenew` becomes true, `cancelledAt` is cleared, and the response is `{ accessUntil }`. It
returns `400` for trials, already-active subscriptions, and ended periods (an ended period is
marked `expired`), and `404` when there is no subscription.

### POST `/v1/subscriptions/card-link`

**Middleware:** session → verified email → tenant → owner

Generates a fresh hosted Paystack subscription management link (`GET
/subscription/:code/manage/link`, returned as `{ url }`) so the owner can update the card on an
`active` or `past_due` plan. Paystack's page lets the customer update their card or cancel the
subscription; a cancel there arrives through the existing `subscription.disable` webhook. The link
is generated on demand because it carries a short-lived token, and only `https:` links are
accepted. A plan whose paid period already ended is lazily marked `expired` and returns `400`;
trials (no saved card), `non_renewing` plans (resume renewal first), and plans without a
provider subscription code also return `400`. If Paystack fails nothing changes locally and it
returns `502`.

### POST `/v1/subscriptions/checkout`

**Controller:** `createSubscriptionCheckoutController` · **Middleware:** `verifySession` →
`requireVerifiedEmail` → `requireTenant` → `requireTenantRole("owner")` →
`validateFormData(subscriptionCheckoutSchema)`

Body: `{ "planId": "monthly" }` (strict object).

The service:

1. Rejects when Paystack is not configured for the plan (`503`).
2. Confirms the caller belongs to the tenant and that the tenant owns at least one store.
   No store → `409 "Create your business profile before choosing a subscription."`.
3. Rejects a new checkout when a subscription already has a future `currentPeriodEnd` and is
   `active`, `past_due`, or `non_renewing` (`409`).
4. Reuses the tenant's single pending payment:
   - Same plan with an authorization URL → returns the existing checkout.
   - Different plan → `409`.
   - Initialization younger than 60 seconds → `409 "Checkout is still being initialized..."`.
   - Otherwise atomically claims the retry, verifies the existing reference with Paystack, and
     either resumes it, processes a success, marks a failed/abandoned attempt as failed, or
     creates a fresh payment.
5. Creates/updates the tenant-level `Subscription` as `pending` and initializes Paystack with
   the configured plan code, amount, reference, and metadata (`paymentId`, `planId`).
6. Uses the callback URL `${CLIENT_URL}/onboarding?step=4`; Paystack appends the reference.
7. Responds `200` with `{ authorizationUrl, reference, planId }`.

The model allows only one `pending` `SubscriptionPayment` per tenant via a partial unique index,
and one `Subscription` per tenant.

### GET `/v1/subscriptions/checkout/:reference`

**Middleware:** `verifySession` → `requireVerifiedEmail` → `requireTenant` →
`requireTenantRole("owner")`

- Unknown checkout for this tenant → `404 "Subscription checkout not found."`.
- Invalid UUID reference → `400 "Invalid checkout reference."`.
- While a payment is pending, the **first status check verifies it with Paystack immediately**
  (the old 3-minute wait is gone). Verification attempts are throttled to one per 5 seconds via
  an atomic claim on `verificationAttemptAt`, so the webhook and the browser callback cannot
  double-verify. Outcomes:
  - Success → process the payment event, activate the subscription, and return `succeeded`.
  - Failed/abandoned → mark the payment failed and expire/restore the trial as appropriate.
  - Amount/currency mismatch → mark failed and return `409`.
  - Transaction not found yet → keep the checkout pending and retry on the next poll.
  - Uncertain provider error → `503` with a retry message.
  - Paystack not configured for the plan → `503`.
- The result always re-reads the payment after verification, so a webhook that lands during the
  check cannot be reported as still pending.
- Returns `{ status, planId, subscriptionStatus?, currentPeriodEnd? }` where checkout status is
  `pending`, `succeeded`, or `failed`.

### POST `/webhooks/paystack`

No session or rate limiter. The generic JSON parser captures `req.rawBody` only for this path.

1. `503` when `PAYSTACK_SECRET_KEY` is missing.
2. Required header `x-paystack-signature` plus a raw body; otherwise `400`.
3. HMAC-SHA512 over the exact raw bytes, compared in constant time; invalid → `401`.
4. Normalize and process the event, then respond `200 { received: true }`.

Handled events:

| Paystack event | Internal event | Effect |
| --- | --- | --- |
| `charge.success` | `payment.succeeded` | Match payment reference, validate amount/currency/customer, activate subscription, set onboarding. |
| `invoice.update` (status `success`/`paid`) | `payment.succeeded` | Same as above, using the nested transaction data. |
| `subscription.create` | `subscription.created` | Attach provider subscription/customer codes and possibly extend the paid period. |
| `invoice.payment_failed` | `subscription.payment_failed` | Mark an active/past-due subscription `past_due`. |
| `subscription.not_renew` | `subscription.non_renewing` | Set `willRenew = false` and `cancelledAt`; keep `non_renewing` while the paid period remains, else `expired`. |
| `subscription.disable` | `subscription.disabled` | Same as non-renewing. |

Payment activation:

- Matches the payment by reference. If absent but a subscription code is present, treats it as a
  renewal: finds the subscription, validates the configured amount/currency, and records a
  succeeded payment.
- Mismatched amount/currency or customer email is rejected; a still-pending payment is marked
  failed.
- On success: payment becomes `succeeded`, the subscription is `active` (or `non_renewing` when
  `willRenew` is false), `currentPeriodEnd` is advanced with `$max`, provider codes are stored,
  and the payer's `isOnboarded = true` (the payment initiator, falling back to the tenant
  owner). Renewals are matched by provider subscription code and credited to the tenant.
- Every newly recorded successful payment (first activation or a renewal created by the
  webhook) creates one owner `subscription_payment` notification, deduplicated by payment
  reference, so concurrent/replayed deliveries cannot notify twice. Renewals do not emit the
  `subscription_started` analytics event.

Billing-period calculation (`src/libs/billing-period.ts`): prefer the provider's
`next_payment_date` when it follows the charge; otherwise add the plan's months to the later of
the existing paid period and the payment date. Dates are handled in UTC and clamp month-end
(e.g. Jan 31 + 1 month → Feb 28).

Subscription status is only changed by payment/webhook events. There is no scheduled job that
sweeps `currentPeriodEnd` into `expired`.

## Tiered KYC verification (v1)

Ownashop does not gate signup on verification. Each business (`Tenant`) starts at
`verificationTier: 0` and tracks `onlineCollectionsKobo`, the lifetime total of
successful **online** invoice collections (applied Paystack invoice-payment
webhooks, regardless of later refunds or chargebacks; cash, manual and offline
recorded payments do not count). Pure helpers live in `server/src/libs/kyc.ts`.

- **Thresholds:** Tier 1 at ₦25m (`2_500_000_000` kobo), warning at 80% (₦20m,
  `2_000_000_000` kobo). Tier 2 (₦75m) is deferred.
- **Warning:** after the webhook transaction commits, crossing 80% for an
  unverified business sends one in-app notification (`verification_warning`)
  and one email (`EmailService.sendVerificationWarningEmail`), deduped on the
  tenant warning marker; a verified business never warns again.
- **Cap and fallback:** once `onlineCollectionsKobo >= 2_500_000_000`, or when a
  new checkout would push the total past the cap, online checkout is blocked
  (`getPublicInvoiceService` shows the bank-transfer fallback and
  `initializeInvoicePaymentService` returns the existing 403 paused-style
  message before creating a pending payment). The public bill page reuses the
  same transfer-fallback copy. Cash, manual, invoices, offline capture and
  bank-transfer recording keep working. Tier 1 lifts the cap.
- **Submission (`GET`/`POST /v1/tenant/verification`):** owner-only, `noStore`,
  strict Zod (`idType: BVN|NIN`, 11-digit `idNumber`, `fullName`, ISO
  `dateOfBirth`), and the POST uses `strictLimiter`. `pending` rows older than
  10 minutes are treated as orphaned and cleared so a crashed provider call
  cannot block resubmission forever.
  Provider: Prembly behind `server/src/services/prembly.provider.ts`
  (`PREMBLY_SECRET_KEY`; `test_sk_`/`live_sk_` selects sandbox/live
  provider-side on the single host `https://api.prembly.com`; any other prefix
  fails startup; header `X-API-Key`). BVN Basic uses
  `POST /api/v1/verification/api/bvn_basic/`, NIN uses
  `POST /api/v1/verification/api/nin/`; only the provider `reference_id` is
  stored. Provider not configured returns 503, never a rejection; provider
  errors (`03`/`04`/`05`/unknown) return 503 without consuming a failed attempt.
- **State machine and retries:** `VerificationSubmission` rows move
  `pending → verified | rejected | manual_review`; `active: true` (unique
  partial index per tenant) guards concurrent submissions for pending and
  manual-review rows. At most 3 failed attempts per rolling 24 hours; an admin
  rejection does not consume a provider attempt. Provider response mapping and
  name/DOB normalization live in `server/src/libs/prembly.ts` (retryable codes
  `02`/`10`/`99` and network/429/5xx, max 3 attempts with capped backoff,
  unique `Idempotency-Key` per attempt). Decisions: `00` with matching
  name+DOB → verified; `00` mismatch → rejected `details_mismatch`; `00`
  unknown DOB → manual review; `01` no record → rejected `no_record`;
  `07`/`08` → manual review. Outcomes send in-app notifications and email.
- **Privacy:** raw BVN/NIN, provider records and photos are never stored,
  logged or returned. Rows store only the result, provider reference and
  masked last 4 digits. Account deletion removes verification submissions and
  export includes masked submission history for owners.
- **Admin review:** `GET /v1/admin/verifications?status=manual_review|pending|verified|rejected|all&page&limit`
  and `POST /v1/admin/verifications/:submissionId/{approve,reject}` are open
  to both `admin` and `super_admin` (`requireAdminCapability`), `noStore`,
  strict validation, idempotent `{ changed }`, audited (`admin_verifications_listed`,
  `verification_approved`, `verification_rejected`), with approve confirmation
  `APPROVE` (optional reason) and reject confirmation `REJECT` (reason ≤300
  chars). Business detail includes a `verification` card. Client pages:
  `/dashboard/settings/verification` and `/admin/verifications`.
- **Status note:** controller/routes enforce owner-only access for both owner
  verification routes; admins review through `/v1/admin/verifications`. See
  `server/src/services/verification.service.ts` and
  `admin-verifications.service.ts`.

## Multi-tenant module

Each user belongs to exactly one `Tenant`. Tenant roles are `owner`, `manager`, and `staff`,
separate from the platform `role` (`user`/`admin`/`super_admin`). Registration creates the
tenant with the new user as owner; invitations attach other users to it. A person can only
belong to one active tenant. Removed members keep their `tenantId` but get
`membershipStatus: "removed"`, are rejected by `requireTenant`, and may be re-invited.

All `/v1/tenant` endpoints use `verifySession` → `requireVerifiedEmail` → `requireTenant`:

| Endpoint | Tenant role | Purpose |
| --- | --- | --- |
| `GET /v1/tenant` | any active member | `{ _id, name, owner, role, memberCount }`. |
| `PATCH /v1/tenant/profile` | owner | Business profile: any of `businessName`, `category`, `address`, `logo` (`{ url, publicId }` or `null`). Cascades to every store and the tenant name; a replaced logo asset is deleted; each change is recorded in every location's activity feed. |
| `PATCH /v1/tenant/payout-account` | owner | Body `{ bankName, bankCode?, accountNumber (10 digits), accountName }`. The account customers transfer to; shown on the public bill and in the invoice email. |
| `DELETE /v1/tenant/payout-account` | owner | Removes the transfer account. |
| `GET /v1/tenant/members` | owner, manager | Active members, sorted by rank then join date. A scoped manager sees the owner and only teammates who share at least one location. Each row has `storeIds` and `storeNames`. |
| `PATCH /v1/tenant/members/:userId` | owner | Body `{ "role"?: "manager" \| "staff", "storeIds"?: string[] }` (at least one field). Changes roles or location assignments; the owner only. |
| `DELETE /v1/tenant/members/:userId` | owner, manager | Owner cannot be removed; managers can only remove staff assigned entirely inside their own locations. |
| `GET /v1/tenant/invites` | owner, manager | Pending invitations (expired ones are marked expired first), with `storeIds`/`storeNames`. Scoped managers only see invites inside their locations. |
| `POST /v1/tenant/invites` | owner, manager | Body `{ "email", "role": "manager" \| "staff", "storeIds": string[] }`. Only an owner can invite managers, and a manager can only grant locations they have. |
| `DELETE /v1/tenant/invites/:inviteId` | owner, manager | Revoke a pending invitation (scoped managers only inside their locations). |

The service layer enforces the rules: the owner's role cannot be changed, nobody can change or
remove themselves, managers cannot promote/remove managers, and an email already active in
another tenant is rejected. Re-inviting a pending email updates its role and locations, rotates
its token and resends the email (the response has `resent: true`).

Invitation tokens are 32-byte hex strings; only their SHA-256 hash is stored. Pending invites are
unique per `(tenant, email)` and expire after 7 days.

### Location scope

Every member except the owner is assigned one or more locations (`storeIds` on the Better
Auth `member` row; invitations carry the same field and acceptance copies it onto the
membership, including when a removed member rejoins). The owner is unrestricted. Requests
resolve the scope fresh in `requireTenant`, and services receive it as a `StoreScope`
(`string[] | null`, `null` = unrestricted) from `src/libs/store-scope.ts`:

- Lists and summaries filter to the scope (stores, products' stock rows, invoices, payments,
  transfers, purchase orders, supplier order history, reports/exports, notifications, audit).
- An explicitly supplied store id outside the scope is refused with `403`
  ("You do not have access to this location."); a scoped resource id (invoice, purchase
  order, payment, ...) behaves like a missing one (`404`).
- Nested resources inherit the location: a payment or refund is scoped through its invoice.
- Customer records are shared across the business (identity, credit limit, credit balance),
  while their invoice history, derived balances and aging are scoped. Deleting a customer or
  rotating their statement link is owner-only (or an unrestricted manager) because the
  statement link is business-wide.
- Cache keys include the location scope (`all` or the sorted store ids), so two members with
  different access never share a cached response.

`npm run migrate:member-store-scope` (`server/src/scripts/backfill-member-store-scope.ts`)
pins legacy non-owner members and pending invitations to every active location; it is
idempotent and supports `-- --dry-run`.

Public endpoints (rate-limited with `strictLimiter`):

- `GET /v1/invites/:token` → `{ email, role, tenantName, inviterName, storeNames, expiresAt, accountExists }`.
- `POST /v1/invites/accept` → body `{ token, name?, phone?, password? }`.
  - No account for the email: `name`, `phone`, and a valid `password` are required; a verified
    user is created, joined to the tenant, and the session is regenerated.
  - Existing account: the caller must already be signed in as that email; otherwise `401` with
    "Log in with this email address to accept the invitation." A removed member may re-join.
  - Someone already in the target tenant gets `requiresLogin: true` in the response.
  - The invite is atomically claimed before the membership change and released if the change
    fails.

The invite email is queued through `EmailService.sendTenantInviteEmail` with the link
`${CLIENT_URL}/invite/accept?token=<raw token>`.

## AI order capture module

Optional and off by default: without `AI_API_KEY`/`AI_MODEL` the client hides the
feature and the endpoint answers `503`. Any OpenAI-compatible endpoint works
(`AI_BASE_URL`), so the vendor is configuration, not code
(`src/libs/ai/provider.ts`).

- `POST /v1/ai/order-draft` (verified email, tenant, active subscription, 10/min,
  monthly cap) takes `{ text, storeId }` and returns a **draft**: matched customer
  (or up to 3 candidates), one entry per line with the matched product (or
  candidates) and quantity, and the raw names nothing could explain. It creates no
  invoice and writes no prices; the client fills the normal invoice form and the
  existing issue endpoint revalidates stock, credit and pricing.
- `POST /v1/ai/order-draft/photo` takes `{ photo, storeId }` where `photo` is a
  JPEG/PNG/WebP data URL (about 2 MB of image) of a notebook page, chat screenshot or
  supplier receipt, and returns the same draft shape. The client downscales before
  sending; the server passes the image to the provider and never stores it. An
  authenticated 4 MB JSON parser is mounted for this path before the global 1 MB one.
- `POST /v1/ai/order-draft/voice` takes `{ audio, storeId }` where `audio` is a
  MediaRecorder data URL (webm/mp4/ogg/wav/mp3, capped at ~3.7 MB), transcribes it with
  `AI_TRANSCRIPTION_MODEL`, then runs the same extraction. The draft includes
  `transcript` so the trader can check what was heard. The recording is not stored.
- `POST /v1/ai/purchase-receipt-draft` takes `{ purchaseOrderId, photo }` and reads a
  supplier's paper invoice into suggested receive quantities for that order (never more
  than remains). Advisory: the trader still records the receipt through the normal
  endpoint, which revalidates every quantity.
- `POST /v1/ai/order-feedback` takes the reviewed lines a trader applied
  (`{ matches: [{ rawName, productId }] }`) and learns them in the `productaliases`
  collection (`{ tenantId, rawName, productId, hits }`, unique per business and phrase).
  An alias is checked before fuzzy matching; it is deleted with the tenant.
- The extraction contract is `orderExtractionSchema` in
  `src/libs/ai/order-parser.ts`; the model returns raw names and quantities only.
  Name matching is a pure scorer (`scoreNameMatch`, unit and phone helpers), fed by
  MongoDB anchors and, when configured, Upstash Vector candidates.
- Owner switch: `PATCH /v1/tenant/ai` `{ enabled }` (owner only, audited as
  `ai_settings_changed`). Each parse is audited as `ai_order_capture` with counts
  only - never the message text. `AI_ORDER_DRAFT_MONTHLY_LIMIT` (500) is claimed
  atomically and released when the provider fails.
- Upstash Vector (`UPSTASH_VECTOR_REST_URL`/`_TOKEN`, optional) holds a rebuildable
  index of product text and customer names, one namespace per tenant
  (`tenant-<id>`), with no PII in metadata. It is refreshed best-effort on
  product/customer writes, rebuilt with `npm run reindex:vectors -- [--dry-run]
  [--tenant=<id>] [--reset]`, and deleted with the tenant on account deletion.
- Privacy: OpenCode's inference API is the named AI sub-processor (DeepSeek
  extracts text/photo orders; Whisper transcribes voice notes), documented in
  `PRIVACY.md` and `/privacy` with the conditions (deployment configures AI
  and the business owner enables it; photos are not stored on Ownashop
  servers). Legal review of the sub-processor terms remains an open owner item
  before enabling live capture in production. Prompts and raw order text are
  never logged.

## Data check module

`GET /v1/tenant/data-quality` (owner/manager) returns possible duplicates without
merging anything: customers grouped by a shared phone tail, an identical normalized
name, or a close name, and products grouped by an identical normalized name. It scans
at most the newest 2,000 rows of each kind per business. The client shows the groups in
Settings -> Business profile as links to each record, and the check is advisory: a
merge moves credit, invoices and stock, so a human does it in the normal screens.

## Migration

The multi-tenant backfill has been completed in every environment. Its one-time script and the
legacy collections it read have been removed; a new account gets its tenant at registration, and
membership now lives in Better Auth's `member` collection.

`npm run migrate:product-images` (`server/src/scripts/migrate-product-images.ts`) is an idempotent
one-time backfill that rebuilds `url`, `srcSet`, and `thumbnailUrl` for existing product images
from their stored `publicId`, using the same `buildProductImageUrls()` helper as new uploads.
Use `-- --dry-run` to count changes without writing. It requires the Cloudinary env vars and can
be re-run safely.

`npm run migrate:normalize-emails` (`server/src/scripts/migrate-normalize-emails.ts`) lowercases
and trims legacy `user` and `invitation` email addresses. Registration, invites, and Better Auth
user creation (including OAuth) already normalize new accounts; this backfill fixes older rows
that could no longer sign in or match invitations. Rows that differ only by case are reported as
conflicts and left untouched for manual resolution rather than merged. Supports
`-- --dry-run`.

`npm run migrate:carried-balances` (`server/src/scripts/migrate-carried-balances.ts`) reconciles
invoices created with `carryPreviousBalance` before carried balances were consolidated: older
open bills are closed as `carried`, `carriedFrom` is recorded on the newer bill, and its
carried balance/total is resized to what is still owed on the older bills so the debt is counted
once. Void and draft bills are skipped; if the legacy bill was already carried into a newer
consolidated bill, that newer bill's `carriedFrom` entry, carried balance, and total are reduced
to match, and any overpayment created by the shrink is moved to customer credit. The succeeded
payments' allocations to that bill shrink by the same amount (capped at each payment's
not-yet-reversed portion, and legacy payments with empty allocations are materialized first), so
a later refund or chargeback reverses only what the bill still holds and takes the rest off
credit. Reversal also routes any amount beyond a bill's current paid amount to customer credit.
Invoices created after the fix are skipped, so it is idempotent. Supports `-- --dry-run`, which
keeps pending changes in an in-memory overlay so multiple candidates preview the same result as
the real run without writing.

## Email module

All HTML email bodies share `baseLayout` in `src/libs/email-templates.ts`: the **Ownashop**
letterhead and footer in the app's Ink & Lime theme (ink chrome header with a lime mark, ink
pill buttons, lime code slips, and ledger-style money rows), built from tables and inline
styles with a small mobile media query. Better Auth one-time codes use
`oneTimeCodeTemplate` from the same file, and the low-stock owner alert uses
`lowStockAlertTemplate` (one row per location, named by location and address via
`storeLocationName` in `src/libs/low-stock-alert.ts`). Keep new email markup in
`email-templates.ts` rather than inline HTML at the call site.

### GET `/cron-email`

**Middleware:** `verifyCronSecret` (header `x-cron-secret` must equal `CRON_SECRET`).

Call `startEmailCron()` from `src/jobs/emailcron.ts`:

- Selects up to 10 `queued`/`failed` emails whose `nextRetryAt` is due (or missing) and whose
  `retryCount < maxRetries`, ordered by priority then age.
- Atomically claims each one (`queued`/`failed` → `sending`) so overlapping cron and immediate
  drains cannot double-send.
- Success → delete the queue document.
- Failure → set `failed`, increment `retryCount`, store the error, and schedule the next retry
  with exponential backoff (`5^retryCount` minutes, capped at 24 hours).

Auth emails use a queue-first pattern in `EmailService`: persist with `nextRetryAt = now`,
return to the caller, and fire a background `startEmailCron()` attempt. The scheduled endpoint
is the backstop.

The same endpoint also runs `purgeStaleAccounts()` from `src/jobs/retention.ts`:

- deletes unverified accounts older than 30 days (an owner's tenant is deleted only when no other
  active member remains, otherwise it is skipped and logged);
- deletes invitations past their expiry that were never accepted, whatever their stored status;
- deletes failed email records and emails stuck in `sending` older than 30 days.

`startEmailCron()` also reclaims rows stuck in `sending` for more than 10 minutes, returning them
to the retry path so a crashed worker cannot strand an email (or its recipient address) forever.

The response body is `{ email, retention }`. This schedule is the only retention trigger, so call
`GET /cron-email` at least daily.

### GET `/cron-subscriptions`

**Middleware:** `verifyCronSecret` (same `x-cron-secret` header). Calls
`expireStaleSubscriptions()`, which marks `trialing`, `active`, `past_due`, and `non_renewing`
records `expired` when their trial or paid period has ended. `GET /v1/subscriptions/current`
also expires the caller's subscription lazily on read, so the UI reflects expiry even if the
sweep has not run. Expiry remains a soft prompt — writes are not blocked.

### GET `/cron-uploads`

**Middleware:** `verifyCronSecret` (same `x-cron-secret` header). Calls
`startUploadCron()` from `src/jobs/uploadcron.ts`, which pages through Cloudinary assets under
`ownashop/products/` and deletes any asset older than 24 hours that is not referenced by a
product's `images[].publicId`. Returns `{ scanned, deleted, failed }`.

## Data models

| Model | Key fields |
| --- | --- |
| `user` (Better Auth) | name, unique email, emailVerified, phone, platform role (`user`/`admin`/`super_admin`), isSuspended, isOnboarded, lastLoginAt, image?. |
| `account` (Better Auth) | userId, providerId `credential`, bcrypt password hash. |
| `session` (Better Auth) | userId, token, expiresAt, activeOrganizationId. |
| `verification` (Better Auth) | identifier, value (OTP plus attempts, or a reset token), expiresAt. |
| `organization` (Better Auth) | name, slug, logo?; `_id` equals the Tenant id. |
| `member` (Better Auth) | organizationId, userId, role (`owner`/`manager`/`staff`), status (`active`/`removed`), removedAt?. |
| `invitation` (Better Auth) | organizationId, email, role, status, expiresAt, inviterId, `tokenHash` (our field for the emailed link). |
| `Tenant` | name, unique owner (User ref), isActive, payoutAccount, invoice/transfer/purchaseOrder sequences, verificationTier (`0`/`1`, default 0), onlineCollectionsKobo (default 0), onlineCollectionsWarningSentAt? (80% warning dedupe marker). |
| `VerificationSubmission` | tenantId, ownerId, idType (`BVN`/`NIN`), idLast4 (masked), status (`pending`/`verified`/`rejected`/`manual_review`), active (unique partial index per tenant), failureReason?, provider, providerReference?, submittedAt, failedAt?, reviewedBy?, reviewedAt?, reviewerRole?, reviewReason?. No raw ID or provider payload. |
| `Store` | tenantId, owner (indexed, non-unique), businessName, category[], address, store `{ shop, location, landmark }`, lowStockThreshold (default 10), leadTimeDays (default 7), isDefault (one per tenant via a partial unique index), logo `{ url, publicId }`, archivedAt. |
| `Product` | tenantId, legacy storeId (indexed), name, category, sellingUnit, profile `prices` (integer kobo), global `priceBreaks`, `stockByLocation[]` (`condition: new|damaged`, optional `binLocation` shelf/bin code), `reorderPoints[]` (`storeId`, `value`), legacy unitPriceKobo/quantityInStock summaries plus damagedQuantity, currency (`NGN`), images[] (`{ url, publicId, position, srcSet?, thumbnailUrl? }`, max 5), variantAxes[], variants[]. |
| `Customer` | tenantId, name, phone, email?, notes?, priceProfile (`retail`/`semiWholesale`/`bulkImporter`), creditLimitKobo?, creditBalanceKobo, isActive (soft delete), createdBy. |
| `Supplier` | tenantId, name, phone, email?, address?, notes?, isActive (soft deactivate), createdBy; duplicate active phone per tenant returns 409. |
| `PurchaseOrder` | tenantId, reference (unique per tenant, `PO-0001`), supplierId + supplierSnapshot `{ name, phone, email? }`, storeId, status (`draft`/`ordered`/`partially_received`/`received`/`cancelled`), items[] (`productId`, `variantKey?`, `name`, `sku?`, `quantity`, `receivedQuantity`, `returnedQuantity`, `cancelledQuantity`, `unitCostKobo`, `lineTotalKobo`), subtotalKobo, note?, expectedAt?, orderedAt?, receivedAt?, cancelledAt?, cancelReason?, createdBy. |
| `Invoice` | tenantId, customerId?, customerSnapshot, storeId, number (tenant sequence), tokenHash + tokenVersion (links are derived, only the hash is stored), items[] with catalogue and agreed prices, subtotal/carriedBalance/carriedOut/discount/total/amountPaid/balance kobo, carriedFrom[] (`{ invoiceId, amountKobo }` sources of a carried previous balance), status (`draft`/`sent`/`partial`/`paid`/`carried`/`void`), stockAppliedAt, dueDate?, note?, priceOverriddenBy?, createdBy, sentAt/paidAt, events[] (`sent`/`payment`/`paid`/`void`/`link_rotated`/`carried`/`carried_back` with message, amount, actor, date). |
| `Payment` | tenantId, invoiceId, customerId?, provider (`paystack`/`cash`/`manual`), reference (unique), amountKobo, status (`pending`/`succeeded`/`failed`), channel, paidAt?, recordedBy?. |
| `Notification` | tenantId, type, audience (`all`/`owner`), title, message?, href?, dedupeKey? (partial unique), readBy[], dismissedBy[], createdAt; 90-day retention. |
| `NotificationPreference` | userId (unique), mutedCategories[]; collection `notification_preferences`. |
| `Subscription` | unique tenant, provider, planId, status (`pending`/`trialing`/`active`/`past_due`/`non_renewing`/`expired`), provider codes, currentPeriodEnd, trialStartedAt/trialEndsAt, willRenew, cancelledAt, lastPaymentReference. |
| `SubscriptionPayment` | tenant, optional user (payer), planId, provider, unique reference, amount, currency, status, authorizationUrl, initializationAttemptAt/verificationAttemptAt, paidAt, periodEnd; one pending payment per tenant. |
| `EmailQueue` | to, subject, html, priority, status, retryCount/maxRetries, error fields, nextRetryAt, timestamps; stored in the `email_queue` collection. |
| `StockAdjustment` | tenantId, storeId, productId, variantKey?, reason (`damaged`/`lost`/`expired`/`correction`/`stocktake`/`restock`), previousQuantity, newQuantity, delta, note?, adjustedBy, createdAt; stored in `stock_adjustments`. |
| `LocationActivity` | tenantId, storeId, actorId?, type (`adjustment`/`transfer_out`/`transfer_in`/`receipt`), message, metadata?, createdAt; stored in `location_activities` and capped by a 30-item read. |

## Sessions, rate limits, and configuration

- Cookie: Better Auth's `ownashop.session_token`, HTTP-only, `sameSite: "lax"`, secure in
  production, 24h with hourly refresh (`server/src/config/auth.ts`). Sessions live in the
  `session` collection; the legacy `_ownashop` cookie and `sessions` collection have been removed.
- `globalLimiter`: 600 requests / 15 min for `/v1` in production (10,000 in development).
  `attachAuthSession` resolves the session first, so authenticated requests are keyed by user
  and anonymous ones by client IP.
- `strictLimiter`: 20 requests / 15 min on public auth routes, account export/delete, and
  `/auth/users` in production (1,000 in development).
- `customRateLimiter(n, minutes)`: used by uploads with `n = 5`, 15-minute window (n × 20 in
  development).
- Rate-limit counters are shared across instances. When `UPSTASH_REDIS_REST_URL` and
  `UPSTASH_REDIS_REST_TOKEN` are set they live in Upstash Redis
  (`src/libs/upstash-rate-limit-store.ts`): one Lua round trip does `INCR`, sets the window
  expiry on the first hit, and returns the TTL. Otherwise they fall back to the MongoDB
  `ratelimits` collection (`src/libs/rate-limit-store.ts`) with an atomic upsert and a TTL index
  on `resetAt`; that index is created after the Mongo connection opens because middleware is
  constructed at import time.
- Password resets and account deletion call `destroyUserSessions` to delete every stored session
  for that user from Better Auth's `session` collection.
- Required env keys (`src/config/keys.ts`): `MONGO_URI`, `NODE_ENV`, `DB_NAME`, `INVOICE_TOKEN_SECRET`,
  `BETTER_AUTH_SECRET`, `CRON_SECRET`, `BREVO_API_KEY`, `CLIENT_URL`, `PAYSTACK_SECRET_KEY`,
  `PAYSTACK_PLAN_MONTHLY`, `PAYSTACK_PLAN_SIX_MONTHS`, `PAYSTACK_PLAN_ANNUAL`.
- Optional: `BETTER_AUTH_URL` (defaults to the local server origin),
  `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` (both needed for Google sign-in),
  `EMAIL_OWNER`, `UPSTASH_REDIS_REST_URL`,
  `UPSTASH_REDIS_REST_TOKEN`, `PUBLIC_API_URL`, `QSTASH_TOKEN`,
  `QSTASH_CURRENT_SIGNING_KEY`, `QSTASH_NEXT_SIGNING_KEY`, `CLOUDINARY_CLOUD_NAME`,
  `CLOUDINARY_API_KEY`, `CLOUDINARY_SECRET_KEY`, `PREMBLY_SECRET_KEY`. Cloudinary uploads
  require all three Cloudinary values at runtime; when any is empty, `/v1/upload` responds
  `503` with a configuration message instead of attempting an upload. When
  `PREMBLY_SECRET_KEY` is empty, identity verification submissions return `503` instead of
  contacting Prembly. A non-empty key must start with `test_sk_` or `live_sk_` or
  the server refuses to start. Only the ID number is sent to Prembly; the name
  and date of birth are compared locally against the returned record.
- `server/.env.example` documents all required and optional keys, including `BREVO_API_KEY` and the
  optional `UPSTASH_REDIS_*` and `CLOUDINARY_*` values. Copy it to `.env` and fill in real values.

## Analytics and error tracking

Both are optional and off unless configured; local development never sends data.

**Client** (`client/src/lib/analytics.ts`, `client/src/lib/sentry.ts`):

- `VITE_POSTHOG_KEY` (and optional `VITE_POSTHOG_HOST`) enables PostHog in a
  production build only. Pageviews come from the router (one per navigation),
  autocapture and session recording are disabled, and only named events are
  sent: `registered`, `email_verified`, `onboarding_step_completed`,
  `product_created`, `invoice_issued`, `payment_recorded`, `invite_sent`.
  Users are identified by internal id and role.
- `VITE_SENTRY_DSN` enables Sentry; the root ErrorBoundary reports caught route
  errors with cookies and headers stripped.

**Server** (`server/src/config/analytics.ts`, `server/src/config/sentry.ts`):

- `POSTHOG_KEY` (production only) sends server-side `invoice_issued`,
  `payment_received`, and `subscription_started` events, so the funnel survives
  ad-blockers. Events carry ids and amounts, never customer names or contact
  details. The client is flushed on graceful shutdown.
- `SENTRY_DSN` reports 5xx errors from `appErrorHandler` with request cookies,
  headers, and bodies removed.

Privacy: see `PRIVACY.md`. Retention and deletion of analytics data is governed
by the PostHog and Sentry projects, not the app database.

## Client scope

Implemented routes (`client/src/routes/index.tsx`):

| Path | Purpose |
| --- | --- |
| `/` | Home placeholder. |
| `/auth/login` | Email/phone + password login. |
| `/auth/register` | Name, phone, email, password registration. |
| `/verify-account` | OTP verification from the email link. |
| `/forgot-password` | Request a reset link. |
| `/reset-password` | Set a new password with a live strength meter. |
| `/onboarding?step=1..4` | Store details → location → first product → subscription. |
| `/onboarding/success` | Post-payment success page with plan, amount, billing, status, next billing date, and payment reference. |
| `/dashboard` | Business shell with tenant name, team/billing links, and sign out. |
| `/dashboard/account` | Profile summary, data export download, and password-confirmed account deletion. |
| `/team` | Members, roles, pending invitations, invite form, revoke/remove actions. |
| `/invite/accept` | Public invitation review and acceptance (new or existing account). |
| `/access-removed` | Explains that team access was removed and offers sign out. |

Route middleware:

- `requireAuth`: no session → `/auth/login?redirectTo=...`; removed member → `/access-removed`;
  unverified → `/verify-account`; authenticated but not onboarded and not already on an
  `/onboarding` path → `/onboarding`. Once onboarded, an `/onboarding` path (except
  `/onboarding/success`) redirects to `/dashboard`; `/dashboard/products` and `/team` still render.
- `guestMiddleware`: redirects authenticated users away from auth screens to their correct
  destination — removed → `/access-removed`, unverified → `/verify-account`, not onboarded →
  `/onboarding`, otherwise → `/dashboard`. `redirectTo` is still honoured (so an invited user can
  log into the right account), as is visiting `/verify-account` while unverified.

Routing performance:

- Every dashboard page is a `lazy` route. The framework is split into `react`, `router`, and
  `query` chunks (`client/vite.config.ts`) so an app deploy doesn't invalidate them for returning
  visitors.
- Sidebar links use `prefetch="intent"`; the mobile drawer uses `prefetch="viewport"`.
- Detail routes (product, product form, invoice, payment, customer, transfer, location, purchase
  order) declare loaders in `client/src/routes/loaders.ts` that `ensureQueryData` their page query. A static
  loader runs in parallel with the lazy chunk download, so the page waits `max(chunk, request)`
  instead of both in sequence. Failures are swallowed so each page keeps its own error state.
- List routes deliberately have no loaders: a skeleton renders immediately instead of the
  navigation blocking on the API.
- A pathless route inside `/dashboard` carries `DashboardErrorBoundary`, so a page error renders
  inside the shell (sidebar and header stay usable).
- Unknown URLs hit `*` catch-all routes at the root and inside `/dashboard`, rendering a 404 page
  with `noindex` (an SPA answers 200 for every path). Thrown errors still use the boundaries; the
  two mechanisms have separate jobs.
- Query defaults (`client/src/lib/utils.ts`): 30s `staleTime`, window-focus refetch, one retry.

Onboarding:

1. Progress is saved to `localStorage` under `ownashop:onboarding:progress`: current step,
   step-1/2 form draft, store ID, and the last Paystack checkout reference. A plain `/onboarding`
   visit redirects to the saved step; an explicit `?step=` in the URL wins. The legacy
   `sessionStorage` store ID is migrated on first read. Progress is cleared after a confirmed
   success page and on registration. The onboarding **Logout** button ends the session and
   returns to `/auth/login` but deliberately keeps the saved progress, so signing back in resumes
   the same step. (Logout from the dashboard or access-removed screen clears it.)
2. Step 1 and 2 keep their form values in that draft; step 2 submits `POST /v1/stores`. If a
   stored store ID is missing, step 3/4 restores it from `GET /v1/stores` instead of resetting
   to step 1. A saved step is never trusted when its prerequisite draft/store is missing.
3. Step 3 submits `POST /v1/products` or can be skipped.
4. Step 4 loads plans and the current tenant subscription. The primary action starts the
   no-card 7-day trial via `POST /v1/subscriptions/trial`; a secondary "Pay now" action submits
   checkout and redirects to Paystack. During an active trial the primary action becomes
   "Continue to payment"; with a paid plan it links to the dashboard.
5. The checkout reference is saved when checkout starts, so it survives a reload even if the
   callback query is lost. After a Paystack callback, the page polls
   `GET /v1/subscriptions/checkout/:reference` every 3 seconds, capped at 3 minutes with a
   "still confirming" message. That endpoint verifies the pending payment on the first call, so
   a successful callback is confirmed before the redirect; only `pending` keeps the user waiting.
   On success it invalidates the session query and replaces the URL with
   `/onboarding/success?reference=<reference>`. A trial finishes at `/onboarding/success?trial=1`.
6. The success page loads the matching status plus the public plan list and shows the plan name,
   amount, billing cadence, subscription status, next billing date or trial end date, and (for
   payments) the reference. It handles loading, pending, and failed states with retry actions,
   then links to `/dashboard` or `/`.
7. The dashboard shows a soft subscription banner: trialing → trial end date and "Choose a
   plan"; expired/past due → "Manage plan"; none/pending → "Start your free trial" prompt.
   It does not block feature writes. Settings → Billing shows plan status, cancel/resume
   controls for owners (trials say "Cancel trial" and cancelled trials show a "Trial cancelled"
   state), and a refund-terms link. Active and past-due plans with a Paystack subscription show
   "Update card", which requests `/v1/subscriptions/card-link` and sends the owner to Paystack's
   hosted page (primary action when past due). Checkout is only offered for no plan, expired
   plans, or a trial; mid-period plan changes are not supported, so active subscribers are told
   to cancel renewal and choose a new plan after the period ends.

Team management:

- `/team` loads `/v1/tenant/members` and `/v1/tenant/invites` for owners/managers. Staff see an
  explanatory read-only panel. Owners can change roles; owners and managers can remove staff and
  revoke invitations.
- `/invite/accept?token=...` loads the public invite details. If an account already exists, it
  deep-links to `/auth/login?redirectTo=/invite/accept?token=...` when the visitor is signed in
  as someone else. Otherwise it collects name, phone, and password to create the account.
  Login honours `redirectTo`, sends removed members to `/access-removed`, and sends onboarded users
  to `/dashboard`.

## Verification commands

```bash
# Server (from server/)
npm run dev
npm run typecheck   # tsc --noEmit -p src/tsconfig.json
npm test

# Client (from client/)
npm run dev        # Vite on port 3900, proxies /api to :3800
npm run build
npm run lint       # clean
```

`npm test` covers billing calculations, Paystack webhook signatures, payment-initialization and
verification retry rules, product image validation, email normalization, and the 7-day trial
date helper. `.github/workflows/ci.yml` runs the server typecheck/tests and the client
lint/build on every push and pull request.

Live database and Paystack test-card checks are documented in [tasks/smoke-test.md](./tasks/smoke-test.md);
they must be run on staging and cannot be automated from the local environment.

## Known gaps

These are current implementation facts, not planned features:

1. **Subscription writes are gated, reads stay open.** Product, store, customer, invoice,
   payment-recording, transfer, supplier, and purchase-order writes require a live subscription
   via `requireActiveSubscription`; reads remain open so expired tenants can view their data.
   Payment refunds stay allowed so a lapsed trader can still correct the ledger.
2. **No automatic trial conversion (intentional).** The free trial stores no card and makes no
   Paystack call. Conversion depends on the in-app prompt; automatic charging would need a
   Paystack authorization flow and `start_date` scheduling.
3. **Legacy email rows need the normalization migration.** New accounts are stored with a
   trimmed lowercase email (registration, invites, and Better Auth user creation including
   OAuth); run `npm run migrate:normalize-emails` once on older databases. Duplicate rows that
   differ only by case are reported, not merged.
4. **Legacy multi-tenant backfill retired.** The one-time tenants script no longer exists; newer
   idempotent migrations are listed under [Migration](#migration).

## Not yet implemented from `PRD.md`

- One-time virtual account numbers per bill (checkout currently redirects to Paystack, which shows
  the transfer details; a per-bill account needs provider support/approval).
- Automated WhatsApp/SMS messages (the client opens a pre-filled WhatsApp message; receipts are
  emailed when the customer has an email).
- Offline card payments and online checkout (offline capture covers invoices and cash/manual
  payments; online payments require a connection).
- Mid-period plan changes (owners cancel renewal and choose a new plan after the current period
  ends).

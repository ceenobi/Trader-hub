# Controller Guide — Current API Implementation

> Scope: this guide documents the server modules that are implemented today: auth,
> multi-tenant teams and invitations, stores, products, customers, invoices, uploads,
> subscriptions/Paystack, and the email queue/cron. It also records the matching client flows
> and known gaps.
> Product inventory, multi-location stock transfers, customer records, invoices with a public
> no-login payment page, and threshold-based low-stock alerts are implemented. Offline sync and
> velocity-based alerts are not implemented and are listed at the end.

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
| `/cron-low-stock` | `routes/lowstock-cron.routes.ts` | Threshold-based low-stock email alerts with daily dedupe. |
| `/v1/auth` | `routes/auth.routes.ts` | Auth and user endpoints. |
| `/v1/stores` | `routes/store.routes.ts` | Location list/create/edit/delete (stores are locations). |
| `/v1/products` | `routes/product.routes.ts` | Paginated list/search (incl. archived), create, update, archive/delete/restore. |
| `/v1/transfers` | `routes/stock-transfer.routes.ts` | Three-stage stock transfers between locations. |
| `/v1/customers` | `routes/customer.routes.ts` | Customer records, balances, and credit. |
| `/v1/invoices` | `routes/invoice.routes.ts` | Invoices, payments, void, and customer links. |
| `/pay` | `routes/public-invoice.routes.ts` | Public no-login invoice page and checkout start. |
| `/v1/upload` | `routes/upload.routes.ts` | Cloudinary upload/delete; session, verified email, and tenant required. |
| `/v1/subscriptions` | `routes/subscription.routes.ts` | Plans, free trial, current subscription, checkout, checkout status. |
| `/v1/tenant` | `routes/tenant.routes.ts` | Business summary, members, and invitations. |
| `/v1/invites` | `routes/invite.routes.ts` | Public invitation lookup and acceptance. |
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
  effect immediately. `requireTenantRole(...)` adds a tenant-role check; `requireAdmin(...)` is
  only for the platform role.
- Errors from services are returned as `{ success: false, status, message }` and mapped by
  controllers. Unexpected exceptions reach `appErrorHandler`.

## Auth module

Mounted at `/v1/auth`.

### POST `/v1/auth/register`

**Controller:** `registerUserController` · **Middleware:** `strictLimiter` →
`validateFormData(signUpSchema)`

```json
{
  "name": "Ada Obi",
  "email": "ada@example.com",
  "phone": "+2348012345678",
  "password": "SecurePass123!"
}
```

Steps:

1. Hash the password with bcrypt cost 12 (`src/libs/password.ts`) before the lookup, so new and
   existing addresses take similar time.
2. Look up a user by `email` **or** `phone`. If one exists, send the appropriate email to the
   address already on file — a fresh verification code for an unverified account, otherwise an
   "account already exists" email — and return the same generic response as a new registration.
   A duplicate-key race during creation is handled the same way. "Account already exists" notices
   are capped at one per hour per account.
3. Generate a 6-digit OTP and a 15-minute expiry. A repeat verification email within 60 seconds is
   silently skipped to prevent email flooding.
4. Pre-generate a tenant ObjectId, create the user linked to it with `tenantRole: "owner"` and
   `membershipStatus: "active"`, then create the `Tenant` with that same `_id`. The platform
   role now defaults to `"user"`. If tenant creation fails, the user is deleted again (there is
   no transaction).
5. Queue the verification email first, then trigger a background delivery attempt. The link is
   `${CLIENT_URL}/verify-account?email=<encoded email>`.
6. Respond `201` with a generic message and `body: { message: "Check your email to continue." }`.
   **No session is created here.** The response is identical for new and existing accounts, so it
   cannot be used to discover whether an email or phone is registered.

`signUpSchema` requirements: name ≥ 3 chars; valid email; password ≥ 8 chars with uppercase,
lowercase, digit, and special character; phone matching `^\+\d{10,15}$`.

### POST `/v1/auth/login`

**Controller:** `loginUserController` · **Middleware:** `strictLimiter` →
`validateFormData(loginSchema)`

```json
{
  "identifier": "ada@example.com",
  "password": "SecurePass123!"
}
```

`identifier` accepts an email or a phone in `+` plus 10–15 digits. A legacy `email` field is
preprocessed into `identifier` for compatibility.

Steps:

1. Search by `phone` when the identifier matches the phone format; otherwise search by `email`.
   The password field is selected explicitly (`select: false` on the model).
2. Not found → perform a dummy bcrypt comparison and return `401 "Invalid email, phone, or password"`
   so timing matches a wrong password.
3. Active lockout (`lockoutUntil > now`) → the same generic `401`; the response does not disclose
   that the account exists.
4. Wrong password: increment `failedLoginAttempts`. On the fifth failure, set a 30-minute lockout;
   every failure returns the same `401`.
5. Correct password: a suspended account → `403 "This account cannot sign in. Please contact support."`.
   Otherwise, transparently re-hash legacy cost-10 hashes at cost 12, reset failed attempts and
   lockout, set `lastLoginAt`, save.
6. Regenerate/save the session with `userId`, `role`, `tenantId`, and `tenantRole`.
7. Respond `200` with
   `{ success: true, message: "Logged in successfully", body: { user: { email, emailVerified, isOnboarded, tenantId, tenantRole, membershipStatus } } }`.

Login does **not** require a verified email. Unverified users can log in and are redirected by
the client to verification.

### POST `/v1/auth/verify-account`

**Controller:** `verifyEmailController` · **Middleware:** `strictLimiter` →
`validateFormData(verifyEmailSchema)`

Email is a query parameter; OTP is in the body:

```
POST /v1/auth/verify-account?email=ada@example.com
```

```json
{ "otp": "123456" }
```

Behaviour:

1. Look up the user by the trimmed email.
2. Unknown email, already verified, missing/expired OTP, five failed attempts, or a wrong code all
   return the same `400 "Invalid or expired verification code."` so the endpoint does not reveal
   account state.
3. A wrong code increments `otp.attempts` and saves.
4. Correct code → set `emailVerified = true`, clear `otp` and `otpLastSentAt`.
5. Regenerate/save the session with `userId`, `role`, `tenantId`, and `tenantRole` — verifying the
   code proves control of the inbox, so the user is signed in here (not at registration).
6. Respond `200` with `{ message: "Email verified successfully.", body: { message: "You can now continue." } }`.

`verifyEmailSchema` only enforces a minimum length of 6; it does not enforce exactly six digits.

### POST `/v1/auth/resend-otp`

**Controller:** `resendOtpController` · **Middleware:** `strictLimiter` →
`validateFormData(resendOtpSchema)`

Body: `{ "email": "ada@example.com" }`

- Always returns the same generic success message, whether the address is unknown, already
  verified, or cooling down.
- For an unverified account outside the 60-second cooldown, generate a new OTP, reset attempts,
  save, and queue the same verification email.
- Repeats within the cooldown are silently skipped to prevent email flooding.

### POST `/v1/auth/forgot-password`

**Controller:** `forgotPasswordController` · **Middleware:** `strictLimiter` →
`validateFormData(forgotPasswordSchema)`

Body: `{ "email": "ada@example.com" }`

The response is identical whether or not the account exists (prevents email enumeration). For
an existing account:

1. Generate a 32-byte hex reset token.
2. Store only its SHA-256 hash plus a 15-minute expiry.
3. Queue a reset email whose link is
   `${CLIENT_URL}/reset-password?token=<raw token>`, matching the client route. A successful
   reset redirects to `/auth/login`.

### POST `/v1/auth/reset-password`

**Controller:** `resetPasswordController` · **Middleware:** `strictLimiter` →
`validateFormData(resetPasswordSchema)`

Token is a query parameter; the new password is in the body:

```
POST /v1/auth/reset-password?token=<token_from_email>
```

```json
{ "password": "NewSecurePass123!" }
```

- Missing/blank token → `400 "No token provided."`.
- Hash the incoming token and find a user whose stored hash matches and whose expiry is in the
  future. Otherwise → `400 "Invalid account or expired reset token."`.
- Hash the new password at bcrypt cost 12, clear reset-token fields, reset failed attempts and
  lockout, set `passwordChangedAt`, save.
- Delete every stored session for the user (`destroyUserSessions`), so a stolen cookie cannot
  outlive the credential change.
- Respond `200 "Password reset successful. You can now log in with your new password."`.

### GET `/v1/auth/account/export`

**Controller:** `exportAccountController` · **Middleware:** `strictLimiter` → `verifySession` →
`requireVerifiedEmail`

Returns a JSON snapshot of the account, business, team members, stores, products, stock transfers,
invitations, subscription, and subscription payments. Passwords, OTPs, reset tokens, and lockout
counters are excluded. The response is sent `Cache-Control: no-store`.

Access follows the caller's role: a removed member receives only their own account record, staff
never receive team, invitation, or payment data, and managers receive team and invitation data but
not subscription payments. The dashboard **Account** page downloads it as a file.

### DELETE `/v1/auth/account`

**Controller:** `deleteAccountController` · **Middleware:** `strictLimiter` → `verifySession` →
`requireVerifiedEmail` → `validateFormData(deleteAccountSchema)`

Body: `{ "password": "...", "confirmation": "DELETE" }`.

- Wrong password → `401 "Password is incorrect."`.
- An owner with other active members → `409`; remove or transfer the team first.
- An owner without other active members deletes the whole tenant (stores, products, transfers,
  invites, subscription, payments, users, and queued mail).
- A manager/staff member deletes only their user, their pending invites, and queued mail to them.
- Every stored session for the user is deleted and the current cookie is destroyed.

### GET `/v1/auth/me`

**Controller:** `getUserController` · **Middleware:** `verifySession`

Returns a deliberately selected profile, not the full user document:

```json
{
  "success": true,
  "message": "User found",
  "body": {
    "_id": "...",
    "name": "Ada Obi",
    "phone": "+2348012345678",
    "email": "ada@example.com",
    "emailVerified": true,
    "role": "user",
    "isOnboarded": true,
    "tenantId": "...",
    "tenantRole": "owner",
    "membershipStatus": "active",
    "tenantName": "Ada Fabrics",
    "isSuspended": false,
    "lastLoginAt": "...",
    "createdAt": "...",
    "updatedAt": "..."
  }
}
```

Removed members still get a profile, but their tenant routes return `403`.

### GET `/v1/auth/users`

**Controller:** `listUsersController` · **Middleware:** `strictLimiter` → `verifySession` →
`requireAdmin`

Returns an array of users across all tenants with name, email, phone, verification status,
platform role, tenant fields, suspension, and timestamps. Accessible to both `admin` and
`super_admin`. Registration now defaults to `user`, so ordinary traders no longer pass this
check.

### POST `/v1/auth/logout`

**Controller:** `logoutUserController` · **Middleware:** `verifySession`

Destroys the session and responds `200 "Logout successful"`. It does not explicitly clear the
cookie; session destruction plus the store removal is the current mechanism.

## Store module

### GET `/v1/stores`

**Controller:** `listStoresController` · **Middleware:** `verifySession` →
`requireVerifiedEmail` → `requireTenant`

Returns the tenant's stores ordered with the default location first, then by
creation date, with `_id`, `businessName`, `category`, `address`, `store`,
`lowStockThreshold`, `isDefault`, `archivedAt`, and `createdAt`. Pass
`?archived=true` to list archived locations instead of active ones. Tenants that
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
and accepts any subset of `businessName`, `category`, `address`, `store`, `lowStockThreshold`.
`isDefault` is not accepted here; use the `/default` route.

`DELETE` returns `409` while any product stock row or transfer references the location, preventing
orphaned stock. The dashboard **Locations** page uses these endpoints; it shows only location fields
(type, name, landmark, threshold) and inherits business fields from the first store.

### PATCH `/v1/stores/:storeId/archive`

**Middleware:** session → verified email → tenant → owner/manager →
`requireActiveSubscription` → `validateParams` → `validateFormData(archiveStoreSchema)`

Body: `{ "archived": true }` (or `false` to restore). Archiving hides the location
from the default list and transfer/product pickers, clears its default flag (the
oldest remaining active location is promoted), and keeps all stock history.
Restoring brings it back and makes it default only if the business has none.

### POST `/v1/stores/:storeId/adjustments`

**Middleware:** session → verified email → tenant → any tenant role →
`requireActiveSubscription` → `validateParams` → `validateFormData(adjustStockSchema)`

Body: `{ productId, variantKey?, newQuantity, reason, note? }` where `reason` is
`correction`, `damaged`, `lost`, or `expired`. Sets the sellable quantity at the
location, records a `StockAdjustment`, and (for `damaged`) moves the removed units
into the damaged row. `damaged`/`lost`/`expired` can only reduce stock.

### POST `/v1/stores/:storeId/stocktake`

**Middleware:** same as adjustments, with `stocktakeSchema`.

Body: `{ "items": [{ "productId": "...", "variantKey": "...", "countedQuantity": 12 }] }`.
Sets each counted quantity and records an adjustment only when the count differs.
Returns `{ checked, changed }`.

### GET `/v1/stores/:storeId/activity`

Returns the latest activity entries for the location (adjustments, counts,
archive/restore, default and threshold changes, transfers in/out). `limit` is
1–100 (default 30). Entries live in the `location_activities` collection.

### POST `/v1/stores`

**Controller:** `createStoreController` · **Middleware:** `verifySession` →
`requireVerifiedEmail` → `requireTenant` → `requireTenantRole("owner", "manager")` →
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
  is not changed.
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
    { "storeId": "507f1f77bcf86cd799439011", "quantity": 40, "condition": "new" },
    { "storeId": "507f1f77bcf86cd799439011", "quantity": 3, "condition": "damaged" },
    { "storeId": "507f1f77bcf86cd799439012", "quantity": 0 }
  ],
  "images": [
    {
      "url": "https://res.cloudinary.com/.../ojahub/products/<tenant>/<draftId>/0.jpg",
      "publicId": "ojahub/products/<tenant>/<draftId>/0",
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
  pairs or foreign locations are rejected. The server stores one row per location/condition and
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
  `ojahub/products/<tenantId>/<draftId>/<index>` form, and an integer `position` from 0 to 4.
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
- Client page: `/dashboard/transfers`. The detail page's "Move stock" button and the sidebar link
  route there.

## Customer module

Mounted at `/v1/customers`. All routes require a session, verified email, and a tenant; writes
also require an active subscription and any tenant role.

- `GET /` lists active customers with `search` (name, phone, email), `page`, and `limit`. Each row
  includes `balanceKobo` and `openInvoices` aggregated from open invoices.
- `POST /` adds a customer: `name` and `phone` are required; `email`, `notes`,
  `priceProfile` (`retail`/`semiWholesale`/`bulkImporter`), and `creditLimitKobo` are optional.
  A duplicate active phone number in the tenant returns `409`.
- `GET /:customerId` returns the customer plus their latest invoices.
- `PATCH /:customerId` updates the same fields.
- `DELETE /:customerId` soft-deletes (`isActive: false`). It returns `409` while the customer has
  open invoices, so debt cannot be lost.
- Client pages: `/dashboard/customers`, `/dashboard/customers/add`, and
  `/dashboard/customers/:customerId`.

## Invoice module

Mounted at `/v1/invoices`. Customer-facing money records; the server owns all pricing and totals.

- `POST /` creates and immediately issues an invoice: `customerId`, `storeId` (where stock
  leaves), `items` (`productId`, optional `variantKey`, `quantity`, optional negotiated
  `unitPriceKobo`), optional `discountKobo`, `carryPreviousBalance`, `dueDate`, `note`, and
  `overrideCreditLimit`/`overrideReason`.
  - Prices come from the customer's profile, then the highest qualifying quantity break. A
    negotiated price is stored beside the catalogue price and marks `priceOverriddenBy`.
  - Stock is deducted from the location once, at issue (`stockAppliedAt`), from the variant stock
    rows; product summaries are rebuilt. The request fails if any line lacks stock.
  - `carryPreviousBalance` adds the customer's open balance as `carriedBalanceKobo`.
  - A customer `creditLimitKobo` blocks the invoice with `409`; owners can override with a reason.
  - Returns the invoice plus the plaintext `token` and `payUrl`. Only the token hash is stored.
  - When the customer has an email, the invoice email (items total, balance, due date, pay link) is queued automatically through the existing email queue. A queue failure never fails the invoice.
- `GET /` lists invoices (`search`, `customerId`, `status`, pagination).
- `GET /:invoiceId` returns the invoice, recent payments, and the regenerated pay link.
- `POST /:invoiceId/payments` records cash/manual money (`amountKobo`, `method`, `note`).
  It settles the customer's oldest open invoices first; any surplus becomes customer credit.
  A successful payment (webhook or manual) queues a receipt email to the customer when they
  have an email address.
- `POST /:invoiceId/void` cancels an unpaid invoice and restores its stock.
- `POST /:invoiceId/rotate-token` invalidates the old customer link and returns a new one.
- Client pages: `/dashboard/invoices`, `/dashboard/invoices/new`,
  `/dashboard/invoices/:invoiceId`.

### Public invoice page

`GET /pay/:token` (no session) serves a small server-rendered HTML bill: business name and
location, items, totals, previous balance, balance, the trader's WhatsApp contact, and a pay
button. After a payment it also shows the last payment (amount, date, reference) as a printable
receipt. `POST /pay/:token/pay` creates a pending payment and redirects (303) to Paystack checkout
(card or bank transfer). The page is rate-limited (120 requests / 15 minutes per key) and is not
part of the React client.

`PUBLIC_API_URL` is the origin used in shared links (defaults to `http://localhost:PORT`).
Paystack `charge.success` webhooks for invoice references are applied by
`processInvoicePaymentEvent` after the subscription handler; the Payment reference is unique and
its status makes repeats idempotent. Amount and currency must match the checkout.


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
accepted from the client: assets go to `ojahub/products/<tenantId>` with public IDs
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
{ "mediaIds": ["ojahub/products/<tenantId>/<draftId>/0"] }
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
`{ status, planId?, trialStartedAt?, trialEndsAt?, currentPeriodEnd?, willRenew }` for the
tenant, where `status` can be `none`, `pending`, `trialing`, `active`, `past_due`,
`non_renewing`, or `expired`. A trial past its end date is lazily marked `expired` on read.
Expiry is currently a **soft prompt only** — writes are not blocked.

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
| `subscription.not_renew` | `subscription.non_renewing` | Set `willRenew = false`; keep `non_renewing` while the paid period remains, else `expired`. |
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

Billing-period calculation (`src/libs/billing-period.ts`): prefer the provider's
`next_payment_date` when it follows the charge; otherwise add the plan's months to the later of
the existing paid period and the payment date. Dates are handled in UTC and clamp month-end
(e.g. Jan 31 + 1 month → Feb 28).

Subscription status is only changed by payment/webhook events. There is no scheduled job that
sweeps `currentPeriodEnd` into `expired`.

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
| `GET /v1/tenant/members` | owner, manager | Active members, sorted by rank then join date. |
| `PATCH /v1/tenant/members/:userId` | owner | Body `{ "role": "manager" \| "staff" }`. |
| `DELETE /v1/tenant/members/:userId` | owner, manager | Owner cannot be removed; managers can only remove staff. |
| `GET /v1/tenant/invites` | owner, manager | Pending invitations (expired ones are marked expired first). |
| `POST /v1/tenant/invites` | owner, manager | Body `{ "email", "role": "manager" \| "staff" }`. Only an owner can invite managers. |
| `DELETE /v1/tenant/invites/:inviteId` | owner, manager | Revoke a pending invitation. |

The service layer enforces the rules: the owner's role cannot be changed, nobody can change or
remove themselves, managers cannot promote/remove managers, and an email already active in
another tenant is rejected. Re-inviting a pending email rotates its token and resends the email
(the response has `resent: true`).

Invitation tokens are 32-byte hex strings; only their SHA-256 hash is stored. Pending invites are
unique per `(tenant, email)` and expire after 7 days.

Public endpoints (rate-limited with `strictLimiter`):

- `GET /v1/invites/:token` → `{ email, role, tenantName, inviterName, expiresAt, accountExists }`.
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

## Migration

`npm run migrate:tenants` (`server/src/scripts/migrate-tenants.ts`) is an idempotent backfill to
run **before** deploying this schema. It creates a tenant for every existing user, sets
`tenantRole`/`membershipStatus`, links stores → tenant, products → their store's tenant, and
subscriptions/payments → their owner's tenant, then drops the legacy unique
`subscriptions.user_1` and partial `subscriptionpayments.user_1` indexes and syncs the new
indexes. Run it once per environment.

`npm run migrate:product-images` (`server/src/scripts/migrate-product-images.ts`) is an idempotent
one-time backfill that rebuilds `url`, `srcSet`, and `thumbnailUrl` for existing product images
from their stored `publicId`, using the same `buildProductImageUrls()` helper as new uploads.
Use `-- --dry-run` to count changes without writing. It requires the Cloudinary env vars and can
be re-run safely.

## Email module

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
`ojahub/products/` and deletes any asset older than 24 hours that is not referenced by a
product's `images[].publicId`. Returns `{ scanned, deleted, failed }`.

## Data models

| Model | Key fields |
| --- | --- |
| `User` | name, unique email, unique phone, password (`select: false`), emailVerified, platform role (`user`/`admin`/`super_admin`, default `user`), isSuspended, isOnboarded, `tenantId`, `tenantRole`, `membershipStatus`, login/lockout fields, OTP, reset-token fields. |
| `Tenant` | name, unique owner (User ref), isActive. |
| `TenantInvite` | tenant, email, role, hashed token, invitedBy, status, expiresAt, acceptedBy/acceptedAt; partial unique `(tenant, email)` for pending invites. |
| `Store` | tenantId, owner (indexed, non-unique), businessName, category[], address, store `{ shop, location, landmark }`, lowStockThreshold (default 10), isDefault (one per tenant via a partial unique index), archivedAt. |
| `Product` | tenantId, legacy storeId (indexed), name, category, sellingUnit, profile `prices` (integer kobo), global `priceBreaks`, `stockByLocation[]` (`condition: new|damaged`), `reorderPoints[]` (`storeId`, `value`), legacy unitPriceKobo/quantityInStock summaries plus damagedQuantity, currency (`NGN`), images[] (`{ url, publicId, position, srcSet?, thumbnailUrl? }`, max 5), variantAxes[], variants[]. |
| `Customer` | tenantId, name, phone, email?, notes?, priceProfile (`retail`/`semiWholesale`/`bulkImporter`), creditLimitKobo?, creditBalanceKobo, isActive (soft delete), createdBy. |
| `Invoice` | tenantId, customerId?, customerSnapshot, storeId, number (tenant sequence), tokenHash + tokenVersion (links are derived, only the hash is stored), items[] with catalogue and agreed prices, subtotal/carriedBalance/discount/total/amountPaid/balance kobo, status (`draft`/`sent`/`partial`/`paid`/`void`), stockAppliedAt, dueDate?, note?, priceOverriddenBy?, createdBy, sentAt/paidAt, events[] (`sent`/`payment`/`paid`/`void`/`link_rotated` with message, amount, actor, date). |
| `Payment` | tenantId, invoiceId, customerId?, provider (`paystack`/`cash`/`manual`), reference (unique), amountKobo, status (`pending`/`succeeded`/`failed`), channel, paidAt?, recordedBy?. |
| `Subscription` | unique tenant, provider, planId, status (`pending`/`trialing`/`active`/`past_due`/`non_renewing`/`expired`), provider codes, currentPeriodEnd, trialStartedAt/trialEndsAt, willRenew, lastPaymentReference. |
| `SubscriptionPayment` | tenant, optional user (payer), planId, provider, unique reference, amount, currency, status, authorizationUrl, initializationAttemptAt/verificationAttemptAt, paidAt, periodEnd; one pending payment per tenant. |
| `EmailQueue` | to, subject, html, priority, status, retryCount/maxRetries, error fields, nextRetryAt, timestamps; stored in the `email_queue` collection. |
| `StockAdjustment` | tenantId, storeId, productId, variantKey?, reason (`damaged`/`lost`/`expired`/`correction`/`stocktake`), previousQuantity, newQuantity, delta, note?, adjustedBy, createdAt; stored in `stock_adjustments`. |
| `LocationActivity` | tenantId, storeId, actorId?, type, message, metadata?, createdAt; stored in `location_activities` and capped by a 30-item read. |

## Sessions, rate limits, and configuration

- Cookie: `_ojahub`, HTTP-only, `sameSite: "lax"`, secure in production, rolling, default 24h
  (`SESSION_MAX_AGE` in ms). Store: MongoDB `sessions` collection via `connect-mongo`.
- `globalLimiter`: 100 requests / 15 min for `/v1`, keyed by session user or IP.
- `strictLimiter`: 10 requests / 15 min on public auth routes, account export/delete, and `/auth/users`.
- `customRateLimiter(n, minutes)`: used by uploads with `n = 5`, 15-minute window.
- Rate-limit counters live in the MongoDB `ratelimits` collection (`src/libs/rate-limit-store.ts`)
  with an atomic upsert and a TTL index on `resetAt`, so limits are shared across instances. The
  index is created after the Mongo connection opens, because middleware is constructed at import
  time.
- Password resets and account deletion call `destroyUserSessions` to delete every stored session
  for that user from the `sessions` collection.
- Required env keys (`src/config/keys.ts`): `MONGO_URI`, `NODE_ENV`, `DB_NAME`, `SESSION_SECRET`,
  `CRON_SECRET`, `BREVO_API_KEY`, `CLIENT_URL`, `PAYSTACK_SECRET_KEY`,
  `PAYSTACK_PLAN_MONTHLY`, `PAYSTACK_PLAN_SIX_MONTHS`, `PAYSTACK_PLAN_ANNUAL`.
- Optional: `SESSION_MAX_AGE`, `EMAIL_OWNER`, `MEMCACHIER_SERVERS`,
  `MEMCACHIER_USERNAME`, `MEMCACHIER_PASSWORD`, `CLOUDINARY_CLOUD_NAME`,
  `CLOUDINARY_API_KEY`, `CLOUDINARY_SECRET_KEY`. Cloudinary uploads require all three
  Cloudinary values at runtime; when any is empty, `/v1/upload` responds `503` with a
  configuration message instead of attempting an upload.
- `server/.env.example` documents all required and optional keys, including `BREVO_API_KEY` and the
  optional `MEMCACHIER_*` and `CLOUDINARY_*` values. Copy it to `.env` and fill in real values.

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

Onboarding:

1. Progress is saved to `localStorage` under `ojahub:onboarding:progress`: current step,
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
   It does not block feature writes.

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
npx tsc --noEmit -p src/tsconfig.json
npm test

# Client (from client/)
npm run dev        # Vite on port 3900, proxies /api to :3800
npm run build
npm run lint       # clean
```

`npm test` covers billing calculations, Paystack webhook signatures, payment-initialization and
verification retry rules, product image validation, and the 7-day trial date helper. There is no
server build npm script, but `.github/workflows/ci.yml` runs the server typecheck/tests and the
client lint/build on every push and pull request.

Live database and Paystack test-card checks are documented in [tasks/smoke-test.md](./tasks/smoke-test.md);
they must be run on staging and cannot be automated from the local environment.

## Known gaps

These are current implementation facts, not planned features:

1. **Subscription is enforced on product/transfer writes, not on store writes.** Product and
   transfer create/update/archive/transition routes require an active subscription; reads remain
   open so expired tenants can view their data. Store creation is not yet gated.
2. **No automatic trial conversion (intentional).** The free trial stores no card and makes no
   Paystack call. Conversion depends on the in-app prompt; automatic charging would need a
   Paystack authorization flow and `start_date` scheduling.
3. **Email/phone normalization is case-sensitive.** Registration does not lowercase email, and
   uniqueness/login lookups use exact case. `Ada@Example.com` and `ada@example.com` can coexist.
4. **Placeholder UI.** Home is still a shell; store selection/management screens are still absent.
   Product list, detail, edit, and transfers screens exist.
5. **Operational gaps.** No stale-`sending` email recovery and no server build/typecheck npm
   script (typecheck is run directly with `npx tsc`). CI and a protected subscription-expiry
   sweep now exist.
6. **Migration must be run once per environment.** Existing databases need
   `npm run migrate:tenants` before the new required `tenantId` and tenant-scoped indexes are
   safe; without it legacy records cannot satisfy the updated schemas.

## Not yet implemented from `PRD.md`

- Store listing, selection, editing, and deletion.
- Warehouse/shop transfer history and audit detail beyond the three status stages.
- One-time virtual account numbers per bill (checkout currently redirects to Paystack, which shows
  the transfer details; a per-bill account needs provider support/approval).
- Automated WhatsApp/SMS messages (the client opens a pre-filled WhatsApp message; receipts are
  emailed when the customer has an email).
- Offline sale capture and later synchronization.
- Demand-based low-stock forecasting using sales velocity and lead time. Threshold-based email
  alerts exist via `/cron-low-stock`, and per-product reorder points override the store threshold.
- Subscription cancellation/management UI and paid-access enforcement outside product/transfer
  writes.

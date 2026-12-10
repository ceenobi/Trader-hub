# Multi-tenant + staff invitations

## Decisions (confirmed)

- Dedicated `Tenant` collection; `User.tenantId` is an ObjectId ref.
- One business per user. Staff join one tenant.
- Tenant-level subscription and payment records.
- Backfill migration for existing users, stores, products, subscriptions, payments.
- Tenant roles: `owner`, `manager`, `staff` (separate from platform `role`).
- Removed members stay attached to the tenant but are blocked; they can be re-invited.
- Existing-account invite acceptance requires authentication as the invited email.

## Server

- [x] Add tenant types, `Tenant` model, `TenantInvite` model.
- [x] Update `User`: `tenantId` ref, `tenantRole`, `membershipStatus`; fix default platform role to `user`.
- [x] Add `tenantId` to `Store` and `Product`.
- [x] Move `Subscription` and `SubscriptionPayment` ownership from user to tenant.
- [x] Add session `tenantId`/`tenantRole`; add `requireTenant` and `requireTenantRole` middleware.
- [x] Registration creates a tenant + owner without transactions.
- [x] Login/get-user/list-users return tenant fields; `/auth/me` also returns name and phone.
- [x] Tenant-scope store and product services/controllers.
- [x] Tenant-scope subscription checkout, status, activation, renewal, and webhook handling.
- [x] Add invite email template + queue method.
- [x] Add tenant member service/controller/routes (list, change role, remove).
- [x] Add invite service/controller/routes (create, list, revoke, inspect, accept).
- [x] Mount new routes.
- [x] Add idempotent backfill migration + npm script.

## Client

- [x] Extend session/types with tenant fields and tenant roles.
- [x] Team management page: members, roles, pending invites, invite form, revoke/remove.
- [x] Invite acceptance page for new and existing accounts.
- [x] Access-removed page for ex-members.
- [x] Update login redirect handling (`redirectTo`, removed members).
- [x] Make dashboard a usable shell with tenant name, team link, sign out.
- [x] Register new routes.

## Verification

- [x] `npx tsc --noEmit -p src/tsconfig.json` (server)
- [x] `npm test` (server) — 12/12 pass
- [x] `npm run build` (client)
- [x] `npm run lint` (client) — clean after removing an unused `badgeVariants` export
- [x] Update `Guide.md`, `Progress.md`, `tasks/lessons.md`

## Review

- Server compiles; focused tests pass. Client builds and lints clean.
- `requireTenant` re-reads membership from MongoDB so role changes/removals cannot be bypassed
  by a stale session.
- Old per-user unique indexes are dropped by the migration before new per-tenant unique indexes
  are synced; running it is a required one-time deployment step for existing databases.
- Subscription checkout/status are owner-only; stores and products remain owner/manager/staff
  scoped as decided.
- Not covered by automated tests yet: the end-to-end invite flow, Paystack callbacks, and the
  migration against a live database. These need a staging smoke test before public launch.
- No git repository exists, so nothing is committed; all changes are in the working tree.

## Notes

- Old Mongo indexes must be dropped: unique `subscriptions.user_1` and the partial
  unique `subscriptionpayments.user_1` pending index. The migration does this.
- Registration had a pre-existing broken required `tenantId`; it now pre-generates the tenant
  ObjectId, creates the user, then the tenant, deleting the user if tenant creation fails.

# 7-day free trial (no card, soft expiry)

## Decisions

- No Paystack interaction at trial start; no card is stored and nothing is auto-charged.
- One trial per tenant; user upgrades manually when the trial ends.
- Soft expiry prompt only — do not block writes on expiry yet.
- Trial fields are history; a later successful payment activates the normal paid subscription.

## Server

- [x] Add `trialing` status and trial date fields to `Subscription`; add a tested 7-day date helper.
- [x] Add `POST /v1/subscriptions/trial` (tenant owner) and `GET /v1/subscriptions/current`.
- [x] Lazily mark expired trials on read; keep paid activation working from trial/expired states.
- [x] Add `GET /v1/stores` so step 4 can be re-entered without `sessionStorage`.
- [x] Preserve an active trial if an upgrade checkout is abandoned or fails.

## Client

- [x] Add trial/current-subscription/store-list types.
- [x] Step 4: primary "Start 7-day free trial", secondary "Pay now", fixed copy, capped polling.
- [x] Onboarding layout: restore store ID from the server; route trial to success with `?trial=1`.
- [x] Success page: trial summary without a payment reference.
- [x] Dashboard: soft trial/expiry banner with upgrade action.

## Verification & docs

- [x] Server typecheck + tests (16/16); client build + lint.
- [x] Update `Guide.md`, `Progress.md`, `tasks/lessons.md`.

## Review

- No card is stored and no Paystack call happens on trial start, so there is no surprise charge.
- One trial per tenant is enforced in the service with a claim-style conditional update and a
  duplicate-key fallback.
- The old "Return to plans" dead end and dashboard "Manage plan" step reset are fixed by
  hydrating the store ID from `GET /v1/stores`.
- Trial history survives a later paid activation; a failed/abandoned upgrade restores the trial
  instead of expiring it.
- Still needs a staging smoke test: start trial → upgrade with a Paystack test card → set
  `trialEndsAt` in the past and confirm the soft banner without a write block.

# Onboarding resume + Paystack callback verification

## Plan

- Persist onboarding step, form draft, store ID, and checkout reference in
  `localStorage`; restore them on mount and clear them after success.
- Verify pending Paystack payments immediately on the first checkout-status
  check (throttled), instead of waiting three minutes for the webhook.
- Confirm and mark onboarding complete before the success page is shown.

## Server

- [x] Add `verificationAttemptAt` to `SubscriptionPayment` and a throttled retry helper.
- [x] Verify pending payments on status lookup: confirm success, mark failures, tolerate not-found.
- [x] Add focused tests for the verification throttle.

## Client

- [x] Add an onboarding-progress helper (load/save/clear) and migrate the old store ID key.
- [x] Restore step/draft/store/reference in the onboarding layout; persist changes.
- [x] Pass the checkout reference through step 4 and persist it when checkout starts.
- [x] Clear progress once the success page shows a confirmed payment/trial.
- [x] Preserve Paystack callback query parameters through login/verification redirects.

## Verification

- [x] Server typecheck + tests (17/17); client lint + build.
- [x] Update `Guide.md`, `Progress.md`, `tasks/lessons.md`.

## Review

- URL step wins when present; saved progress only fills a bare `/onboarding` visit.
- Saved steps are validated against their prerequisites, so stale progress cannot strand a user.
- The first checkout-status call verifies with Paystack; subsequent polls are throttled to 5s and
  an atomic claim prevents concurrent webhook/callback verification.
- `not_found` from Paystack keeps the checkout pending instead of failing it prematurely.
- Needs a staging smoke test: stop at step 1/2, reload, confirm resume; pay with a Paystack test
  card and confirm the success page only appears after the payment is confirmed.

# Close remaining gaps

## Decisions

- Keep the soft expiry prompt (no hard write block).
- Keep the no-card trial (no automatic conversion).

## Work

- [x] Protect `/v1/upload` routes with session/verified-email/tenant middleware.
- [x] Fix password-reset URL and post-reset redirect.
- [x] Add lazy expiry for paid subscriptions and a CRON_SECRET-protected sweep endpoint.
- [x] Add CI workflow for server typecheck/tests and client lint/build.
- [x] Write a staging smoke-test checklist (live Paystack/DB steps cannot run here).
- [x] Update docs and verify all checks.

## Review

- Soft expiry and no-card trial remain intentional per the product owner's decision.
- Live staging checks cannot be executed here; `tasks/smoke-test.md` lists exact steps for the
  database, Paystack test card, invitations, resume, and cron endpoints.
- CI file is added even though this folder is not a git repo yet; it will run once a repo exists.

# Dashboard setup progress card

## Plan

- [x] Match the reference card proportions, spacing, typography, progress ring, completed rows,
  pending rows, and chevron states.
- [x] Wire the product action to onboarding step 3 and keep other unavailable actions as
  clearly handled notices.
- [x] Verify responsive rendering and run the client build/lint.

## Review

- The setup card now matches the reference with a 2/6 progress ring, completed green checks,
  dashed pending indicators, and right chevrons.
- "Add your products" resumes onboarding at step 3. The remaining three unavailable
  setup actions surface a concise "coming soon" toast.
- Client build and lint pass. Vite reports only existing configuration and chunk-size warnings.

# Multiple product images (up to 5)

## Decisions (confirmed by product owner)

- Up to 5 images per product; the first image is the cover.
- Harden the existing `/v1/upload` endpoint and upload images in parallel before product creation.
- Product creation sends image references, not base64.
- Unclaimed uploads are swept after 24 hours by a protected cron endpoint.

## Server

- [x] Add server-derived upload scope (`tenantId` + `draftId` + index) and image validation to `UploadSchema`; remove client-supplied `folder`.
- [x] Return `{ url, publicId, position }` from the upload controller; add an ownership check to media deletion.
- [x] Change `Product` to store an ordered `images` array.
- [x] Change `createProductSchema` to accept up to 5 image references; reject invalid tenant scope/order.
- [x] Rewrite `createProductService` to validate/claim references and roll back uploads on DB failure.
- [x] Update `product.controller.ts` for the service result union.
- [x] Add a CRON_SECRET-protected abandoned-upload sweep (`/cron-uploads`).
- [x] Update focused tests for the new schemas.
- [x] Update the client `Product` type with `images`.

## Verification

- [x] Server typecheck + `npm test` (22/22).
- [x] Client typecheck + `npm run build`.
- [x] Update `Guide.md` and `Progress.md` with the new behavior and the upload contract.
- [ ] Client `npm run lint` — blocked by a pre-existing `react-refresh/only-export-components` error in `src/components/ui/button.tsx` (unrelated to this change).

## Review

- Uploads now happen in parallel through `/v1/upload` before product creation; product creation is
  a small JSON request containing only image references, so the old 8 MB product body limit is no
  longer needed for images.
- Folder and `public_id` are always derived from the session tenant. The client can no longer
  choose a Cloudinary folder, and deletion refuses IDs outside the tenant's folder.
- A failed upload batch is rolled back; a failed product write deletes its uploaded images.
  Abandoned uploads are reclaimed by `/cron-uploads` after 24 hours; a 24-hour age guard means
  in-flight submissions are never swept.
- Product images are claimed by `images[].publicId`; a reference already attached to another
  product is rejected with 409 so deleting one product's images cannot break another's.
- Cross-tenant ownership is enforced in the service (a pure helper is unit-tested), not the Zod
  schema, because the schema has no access to the session tenant.
- Prices are stored as integer `unitPriceKobo` with `currency: "NGN"`, matching the
  subscription/Paystack convention. The onboarding form keeps a naira input and converts once at
  submit; `formatKobo` is the only display path, so no payment or display code does ad-hoc `/100`.
- Still needs a staging smoke test: upload 5 images → create product → confirm Cloudinary IDs are
  tenant-scoped → delete product image via `/v1/upload/delete` → leave an unclaimed upload for 24h
  and call `/cron-uploads`. No product list/edit UI exists yet, so the sweep is only exercised
  through the API.

# Product creation details and opening stock

## Confirmed decisions

- Add product category as user-entered text.
- Retail price is required; semi-wholesale and bulk-importer prices default to retail.
- Support an optional global quantity-price-break schedule.
- Include opening stock for every existing tenant location, initialized to zero.
- Keep photos optional and use the existing protected upload API.

## Work

- [x] Expand server product validation/model/service and retain legacy summary fields.
- [x] Update onboarding product form, tenant location stock, price breaks, profile prices, and photos.
- [x] Add focused validation and contract tests.
- [x] Update `Guide.md` and `Progress.md`.
- [x] Run final server tests/typecheck and client build/lint.

## Review

- New product records store resolved prices and per-location stock; the old `unitPriceKobo`,
  `quantityInStock`, and `storeId` fields remain populated as compatibility summaries.
- Stock input must match every current tenant location exactly once. No inventory adjustment or
  product-list functionality was added.
- Verification passed: server tests (28/28), server TypeScript check, client production build,
  and client lint. The build still reports existing Vite config and large-chunk warnings.

# Product listing, search, and stock health

## Decisions (confirmed by product owner)

- Per-store `lowStockThreshold` (default 10); existing stores fall back to the default in code.
- Full filter set: search, category, sellingUnit, storeId, price range, stockStatus, sort/order.
- Stock summary is part of the `GET /v1/products` response.
- Client-side implementation stays untouched.

## Server

- [x] Add `lowStockThreshold` to Store model and optional create-store schema.
- [x] Add `listProductsQuerySchema` and a query-validation middleware.
- [x] Rewrite `getProductsService` with pagination, filters, per-store stock status, and summary.
- [x] Add `GET /v1/products` route + controller.
- [x] Add supporting Mongo indexes.
- [x] Add focused helper tests and docs updates.

## Verification

- [x] Server typecheck + `npm test` (35/35).

## Review

- `GET /v1/products` is tenant-scoped, validated, and capped at 100 items per page. Invalid
  query parameters return 400 with Zod issue details; unknown params are rejected.
- Search escapes regex metacharacters before building the case-insensitive name/category match.
  Price, category, selling-unit, and store filters are applied in Mongo; stock status is derived
  in the service because thresholds live on the Store documents.
- One streaming cursor builds the page and the summary, so memory stays bounded to the page size
  while summary counts include every non-stock-filter match.
- A product rolls up to `low` if any location is low or out; `out` only when all locations are out.
  This keeps partially out-of-stock products visible in the "needs attention" group.
- Existing stores without `lowStockThreshold` fall back to the code default (10), so no migration
  is required. The client UI is untouched as requested; a later change can expose the threshold.
  A typed client query layer (`features/products/api.ts`, `useProducts`) and list response types
  were added; the products screens now consume them.
- Still needs a staging check with multiple stores and products: confirm pagination totals,
  search escaping, price/store filters, and that per-store thresholds produce the expected
  low/out rollups.
- Added a validated tenant-scoped `GET /v1/products/:productId` with the same stock-health
  computation plus `updatedAt`, and client `getProductQuery`/`useProduct` helpers. No screen
  changes were required for this step.
- Product images now use optimized Cloudinary delivery URLs. The upload response carries
  `url` (`f_auto/q_auto`), `srcSet` (480/800/1200/1600 scaled widths), and a 112px
  `c_fill,g_auto` `thumbnailUrl`; the list thumbnail uses the latter and the detail hero uses
  `srcSet` with `sizes`. Missing optional fields on older images fall back to `url`.
- Added an idempotent `npm run migrate:product-images` backfill that rebuilds optimized URLs for
  existing images from their `publicId`, sharing `buildProductImageUrls()` with new uploads.
  Supports `--dry-run` and requires Cloudinary credentials. Run once per environment.

# Product edit API

## Work

- [x] Add `updateProductSchema` (partial, at least one field, no unknown fields).
- [x] Add `updateProductService` with tenant-scoped lookup, price/stock/image handling, and cleanup.
- [x] Add validated `PATCH /v1/products/:productId` route + controller.
- [x] Add focused schema and invalid-id tests; update `Guide.md` / `Progress.md`.

## Verification

- [x] Server typecheck + `npm test` (39/39).

## Review

- PATCH accepts any subset of name, category, sellingUnit, prices, priceBreaks, stockByLocation,
  and images. `priceBreaks` needed `unwrap()` to drop the create-time default, otherwise an empty
  body was treated as a valid update.
- Stock edits are absolute and require one row per current tenant location, matching creation;
  `quantityInStock` is recalculated and the legacy `storeId` is left alone.
- Image edits replace the set: cross-tenant or already-claimed IDs are rejected, removed assets
  are deleted from Cloudinary, and newly added assets are cleaned up if the DB write fails.
- Client wiring: `features/products/api.ts` now exposes `updateProduct`/`useUpdateProduct` with
  `UpdateProductRequest`/`UpdateProductResponse` types. The hook invalidates the detail and list
  queries on success; no screen changes were needed.

# Product variants (server only)

## Decisions (confirmed by product owner)

- Variants are defined by option axes (Size/Color) with generated combinations.
- Each variant owns its own prices, quantity breaks, per-store stock, and images.
- Existing variant-less products are treated as one implicit Default variant (no DB migration).
- This step covers the server model/API; the client form stays untouched.

## Server

- [x] Add variant constants and model sub-schemas (`variantAxes`, `variants`).
- [x] Extend create/update validation for variants while preserving legacy writes.
- [x] Normalize variants, derive product summaries, and apply in create/update services.
- [x] Expose variants and per-variant stock status in list/detail responses.
- [x] Handle image claiming/cleanup across variants.
- [x] Add focused tests and docs updates.

## Verification

- [x] Server typecheck + `npm test` (43/43).

## Review

- Variant keys are derived from axis option order (`Size:Small|Color:Red`); the service rejects
  mismatched, duplicate, or incomplete combination sets rather than silently correcting them.
- Product-level price/break/image/stock fields are always recomputed from variants on create and
  update, so the existing list filters, sorting, and stock-health summaries stay consistent.
- Variant-less products remain valid: read paths synthesize one `default` variant, and legacy
  writes are normalized into a single variant. No DB migration was required.
- Image ownership/claim checks now cover both product-level and variant image arrays; removed
  variant images are deleted after a successful write, and new ones are cleaned up on failure.
- Client form now supports variants: option axes generate combinations, each with its own prices,
  SKU, stock per location, price breaks, and photos. Variant files are uploaded in one batched
  `/upload` call and distributed back to their variants before create/update.
- Verification: client typecheck, production build, and lint all pass.

# Stock condition (new vs damaged)

## Decisions (confirmed by product owner)

- Condition is tracked per store row, with values `new` or `damaged`.
- Damaged units are excluded from sellable stock and from low/out stock health.
- Server model/API only; the product form stays unchanged in this step.

## Work

- [x] Add `condition` to product/variant stock rows and `damagedQuantity` to the product.
- [x] Accept `new`/`damaged` rows in create/update validation, with unique (store, condition) pairs.
- [x] Derive sellable totals from `new` rows and report damaged totals separately.
- [x] Collapse read responses to one stock row per store with `quantity`, `damagedQuantity`, `status`.
- [x] Add focused tests and docs updates.

## Verification

- [x] Server typecheck + `npm test` (46/46).

## Review

- Existing stock rows without a condition are treated as `new`, so no DB migration is needed.
- A store can have both a new and a damaged row; duplicate rows for the same condition are rejected.
- Stock status uses only new units, so damaged inventory cannot mask a low-stock shortage.
- Client types were updated with `damagedQuantity` and stock conditions. The view-product page now
  shows total new/damaged, a per-location damaged chip, and a Variants summary section with axis
  chips, variant photos, SKUs, prices, stock status, and new/damaged totals. Progress bars and
  status labels still use sellable stock only. The product form now also edits new/damaged per
  location and per variant, hydrating from `damagedQuantity` and submitting both conditions so
  edits preserve damaged counts.

# Product-module gaps (all six)

## Confirmed decisions

- Soft archive by default, explicit purge option that also deletes Cloudinary images.
- Threshold-based low-stock email alerts with daily dedupe; velocity-based alerts wait for sales data.

## Work

- [x] Product archive/delete API + UI.
- [x] Stock transfer workflow (requested → on the way → received) + `/dashboard/transfers` page;
      "Move stock" routes there.
- [x] Low-stock email alerts with dedupe.
- [x] Product list page shows damaged/variant summary.
- [x] Subscription enforced on product writes.
- [x] Fix stale docs (Guide/Progress) and final verification.

## Verification

- [x] Server typecheck + `npm test` (46/46); client typecheck/build/lint.

## Review

- Archive sets `archivedAt` and hides the product from list/detail/update; `?purge=true` deletes it
  and its Cloudinary images. The detail page archives through a modal.
- Restore is available via `POST /v1/products/:productId/restore` and `GET /v1/products?archived=true`.
  The products page has a **Show archived** toggle with a Restore action, and the archive modal
  explains how to restore. Purge is permanent and should be used deliberately.
- The archived toggle is also in the page header and inside the empty state, and the summary/empty
  state queries now follow `showArchived`. Previously an all-archived catalog short-circuited into
  the "No products yet" view before the filter row, hiding the toggle.
- A successful Restore switches back to the normal (non-archived) view and resets the page, so the
  product appears immediately without a manual refresh.

# Remaining / deferred work

Keep this list current when a gap is closed.

- [ ] **Require PRs with green checks on `main`.** Branch protection already requires the CI
  status checks (`Server (typecheck + tests)`, `Client (lint + build)`) and blocks force
  pushes/deletions, but direct pushes are still allowed. Enable "Require a pull request before
  merging" when we want every change gated on a green PR. Paused for now (2026-12-10).

- [ ] **Smart low-stock alerts.** Current `/cron-low-stock` alerts use the fixed per-store
  `lowStockThreshold` with daily dedupe. The PRD wants sales-velocity/lead-time forecasting and
  email alerts. Blocked on a sales model (`Sale` collection and sales history) being implemented.
- [x] **Subscription gating for store writes.** Store create/update/delete now use
  `requireActiveSubscription` alongside product and transfer writes.
- [x] Locations page mirroring onboarding store setup: extend store API (list/edit/delete guards)
      and add `/dashboard/locations` UI. No separate Location model — Store is the location.
- [ ] Broader PRD features are still out of scope here (customers/credit balances, invoices,
  WhatsApp sharing, public payment links, one-time account numbers, payment matching, offline
  capture). See `Guide.md` → "Not yet implemented from `PRD.md`" for the full list.
- Transfers are tenant-scoped, use conditional status transitions, and adjust stock atomically with
  array filters; product-level sellable/damaged summaries are recalculated after each transition.
- Low-stock alerts are threshold-based with a 24-hour per-product dedupe. Velocity/lead-time
  forecasting remains blocked on a sales model.
- Subscription enforcement uses lazy expiry from `getTenantSubscription`; reads stay open.
- Stale Guide/Progress statements about product listing/editing and transfers were corrected.
- Locations reuse the `Store` model: no duplicate Location collection. `GET /v1/stores` now returns
  `lowStockThreshold`; `PATCH`/`DELETE /v1/stores/:storeId` support editing and guarded deletion.
  Deletion is blocked while any product stock row or transfer references the location.
- The locations page shows only location fields (type, name, landmark, threshold); business name,
  category, and address are inherited from the first store for new locations.
- Dashboard visual pass: duplicated hex values were replaced with `DESIGN.md` tokens across the
  products list/detail/form, locations list/detail, transfers, and dashboard home. Shared status
  maps live in `client/src/lib/status.ts`; native form controls use `FIELD_CLASSES` from
  `client/src/lib/form-styles.ts`. Custom inputs gained visible focus rings, icon-only controls use
  44px targets with labels, and loading copy uses `…`.
- The sidebar active state now uses `brand-soft`/`brand-forest` (the documented selected-state pair)
  instead of a solid green fill, and the plan card moved out of the scroll area so it no longer
  overlaps links. Its "Manage plan" link pointed at the non-existent `/billing` route and now goes
  to `/onboarding?step=4`, matching the dashboard layout. The products empty state linked to the
  non-existent `/dashboard/products/new` route and now points at `/dashboard/products/add`.
- Creating a product with variants was silently blocked: the form resolver required the flat
  retail price even though that input is hidden in variants mode, and the client variant stock
  schema rejected the `condition` field. The price is now optional at form level (the non-variant
  branch re-validates the full request) and both client stock schemas accept
  `new | damaged`. Verified end-to-end in the browser: variant product created successfully.

# Security audit and hardening

## Plan

- [x] Write the threat model and findings in `tasks/security-audit.md`.
- [x] Fix `trust proxy` (wrong Express setting key).
- [x] Add a root `.gitignore` for env files, keys, and build output.
- [x] Return generic 500 messages in production; keep details in logs.
- [x] Replace `Math.random()` OTPs with `crypto.randomInt`.
- [x] Mask token/reference/email/otp query values and redact auth/cookie headers in logs.
- [x] Authenticate `/v1/upload` before parsing the 40 MB body.
- [x] Gate localhost CORS origins to non-production.
- [x] Compare the cron secret in constant time.
- [x] Complete `server/.env.example`.
- [x] Apply non-forced dependency updates for server and client.
- [x] Verify server typecheck/tests and client lint/build.

## Approved follow-up (2026-12-09)

- [x] bcrypt cost 12 + rehash-on-login (auth timing change).
- [x] Invalidate sessions after a password reset.
- [x] Shared-store rate limiting (MongoDB-backed store).
- [x] Account deletion/export and a stated PII retention period (`PRIVACY.md`).
- [x] Explicit npm allow-scripts policy + `npm ci` in CI (`npm ci --ignore-scripts` plus an explicit `npm rebuild bcrypt esbuild`).
- [x] Generic auth responses to remove account enumeration.

## Review

- Verification: server typecheck exit 0; `npm test` 49/49 (three new password
  work-factor tests); client `npm run lint` and `npm run build` pass; server
  `npm audit` reports 0 production vulnerabilities and 2 dev-only moderate
  (`nodemon`/`minimatch`); client `npm audit` reports 0.
- Registration no longer creates a session. The user is signed in when the OTP is
  verified, so a generic registration response cannot be distinguished by a
  `Set-Cookie` header.
- The rate-limit TTL index is created after Mongo connects; middleware is built
  at import time, before `connectToDB()`.
- A phone-only registration conflict sends mail to the existing account's email,
  not the unproven submitted address. Verification emails are capped at one per
  minute per account.
- Deletion removes the tenant, users, invites, subscriptions, payments, and queued
  mail; Cloudinary assets are swept by the existing upload cron. Failed email
  records expire after 30 days.
- Production has `autoIndex` disabled; the new user/invite indexes need the
  deployment index step. This is noted in `tasks/security-audit.md`.

## Location flow review + default location (2026-12-09)

Approved scope: the default location is per business, only the owner can change
it, and it drives the Main badge plus smart defaults (ordering, transfer source,
product stock input order).

Findings from the review:

- The "Main" badge was positional (`index === 0` over a `createdAt` sort), not a
  real setting, and nothing else consumed it.
- The location detail page loaded products with `limit: 100`, so its stock
  value, units, and low-stock counts were wrong past 100 products.
- Deleting the "Main" location had no reassignment logic.
- The detail page has no edit/delete actions (only the list page does).
- Location deletion is check-then-delete without a transaction; a stock write
  between the check and delete could orphan references. Accepted for now.

- [x] Persist `isDefault` on the store model; first store becomes the default.
- [x] Owner-only `PATCH /v1/stores/:storeId/default` clears the old flag first.
- [x] List returns the default first and falls back to the oldest store for
  existing tenants with no persisted flag.
- [x] Deleting the default promotes the oldest remaining location.
- [x] Locations list/detail show Main from `isDefault` and a star action for
  owners only.
- [x] Transfer form starts from the default location.
- [x] Detail page paginates all products via `getAllProductsForStore`.
- [x] Verify server typecheck/tests and client lint/build.

## Review (location default)

- Verification: server typecheck exit 0; `npm test` 49/49; client
  `npm run lint` and `npm run build` pass.
- `isDefault` is not accepted by the general store update schema, so the
  owner-only route cannot be bypassed by a manager PATCH.
- The partial unique index on `stores {tenantId}` (`isDefault: true`) makes the
  swap race-safe; the service retries once on `E11000`. It needs the deployment
  index step because production has `autoIndex` off.
- No migration needed: the list service treats the oldest store as the
  effective default until an owner sets one.

## Pending: run-out estimate (deferred 2026-12-09)

The location stock table shows "Run-out estimate: Unavailable" because no
sales history exists. Pick this up when sales/invoicing lands.

- [ ] Add a sale/invoice record with line items (product, variant, location,
      quantity, timestamp).
- [ ] Compute velocity per product+variant+location over a rolling window
      (e.g. 30 days) with a fallback when there are too few sales.
- [ ] Expose `daysRemaining` in the product list response and render it in the
      location table/cards instead of "Unavailable".
- [ ] Use time-to-stockout for low-stock alerts alongside the fixed threshold.
- [ ] Decide the rounding/display format ("≈ 6 days left", "Runs out 12 Jan")
      and the minimum-history rule before showing an estimate.

## Location experience batch (2026-12-09)

Approved scope: the six quick wins and medium items 7-10. Staff-to-location
assignment was deferred: it changes authorization across product, transfer, and
store routes and needs its own security review.

- [x] Locations search, shop/warehouse filters, and an archived view (URL state).
- [x] Needs-attention filter on the location detail page.
- [x] Incoming transfer counts on location cards.
- [x] Directions and WhatsApp share actions on the location detail page.
- [x] Archive/restore locations; archiving promotes another default.
- [x] Stock adjustments with a reason and note (damaged units move to the damaged row).
- [x] Stock count (stocktake) dialog writing batch adjustments.
- [x] Per-product reorder point overriding the store threshold (list status + low-stock cron).
- [x] Location activity feed (adjustments, counts, archive/default/threshold, transfers in/out).
- [x] Verify server typecheck/tests and client lint/build.

### Review

- The stock source of truth is `variants[].stockByLocation`; adjustments update
  a variant row and rebuild the product summary with `deriveProductSummaries`.
- Archive excludes the location from the default list, transfer validation, and
  product pickers while keeping its stock history.
- `reorderPoints` is a product-level per-store override, not a variant field, so
  variant summaries inherit it.
- Race note: adjustments are read-modify-save on the product document; two
  simultaneous counts at the same location can overwrite each other. The
  activity log records both, and a later optimistic-concurrency pass can close it.

## Pending: location features for later

- [ ] Staff assigned to specific locations (deferred from 2026-12-09). Touch
      points: user/membership model, store-list filtering, `requireStoreAccess`
      on transfers/adjustments/stocktake, product stock read/write scoping, the
      team page UI, and a security review.
- [ ] Location sales performance (needs invoices/sales).
- [ ] Suggested transfers from surplus locations to low ones (needs velocity).

# Stock transfer tracking

## Decisions

- Destination confirms receipt by default (the stock physically lands there); any tenant
  member can act, and the timeline records who confirmed.
- One receive step with counts: arrived (default = sent), damaged (default 0), optional note.
  Damaged units credit the destination's damaged stock; the shortfall is recorded as lost in
  transit. Multi-step partial receiving is deferred until split deliveries are real.
- Manual ETA at dispatch, optional courier details (own staff vs dispatch rider, name, phone,
  waybill), human reference `TRF-0001`, cancel only before dispatch.

## Server

- [x] Extend `STOCK_TRANSFER_STATUSES` with `cancelled`; add event/carrier types.
- [x] Extend `StockTransfer` model: reference, events timeline, ETA, courier fields,
      receive counts, cancel fields; indexes.
- [x] Tenant-side transfer sequence + `TRF-####` reference.
- [x] Pure helpers in `src/libs/stock-transfer.ts` (transition guard, receipt reconciliation).
- [x] Service: reference on create, request event, detail read, dispatch, receive with counts,
      cancel; keep stock adjustments and summary refresh.
- [x] Zod schemas: dispatch, receive, cancel; transfer id params.
- [x] Controllers + routes: `GET /:transferId`, `PATCH /:transferId/dispatch`,
      `PATCH /:transferId/received`, `PATCH /:transferId/cancel`.
- [x] Unit tests for helpers (`src/libs/stock-transfer.test.ts`).

## Client

- [x] Types for detail/requests/responses.
- [x] `features/transfers/api.ts`: detail query + dispatch/receive/cancel mutations with
      cache invalidation.
- [x] Status maps: add `cancelled` to `lib/status.ts`.
- [x] Transfer detail route `/dashboard/transfers/:transferId` with timeline, ETA, courier,
      receive/dispatch/cancel dialogs, and SEO handle.
- [x] Transfers list: reference + ETA, status filter chips in the URL, rows open the detail
      page, empty state per filter.

## Verification

- [x] Server typecheck + `npm test`.
- [x] Client `npm run build` + `npm run lint`.
- [x] Browser walkthrough with the test account: create → dispatch (ETA/courier) → receive
      with a shortfall + damaged units → check product stock at both locations; cancel path.

## Review

- Verification: server typecheck exit 0; `npm test` 55/55 (six new transfer
  helper tests); client `npm run lint` and `npm run build` pass; browser
  walkthrough with the test account created, dispatched (ETA + rider + waybill),
  and received (1 arrived, 1 damaged) a transfer, and the product stock matched
  at both locations (source -2, destination +1 new +1 damaged).
- Root causes found during the walkthrough: Mongoose drops operator conditions
  inside `arrayFilters`, and its automatic `updatedAt` made `modifiedCount`
  nonzero for no-op updates. Guards now live in the document query, balance
  updates pass `timestamps: false`, and the helper reports `modifiedCount > 0`.
- Legacy stock rows missing `condition` are healed at write time and backfilled
  by `npm run migrate:stock-conditions` (idempotent, `--dry-run` supported).
- The browser test data was removed afterwards; the test account's product stock
  was restored to its original 5 units at Onipanu.
- Follow-up (2026-12-09): the transfer detail and move-stock forms were migrated
  from raw inputs to the shadcn/Base UI primitives (`Label`, `Input`, `Textarea`,
  `Select` via `Controller`, `FieldError`). `FIELD_CLASSES` remains only for
  older screens until they are migrated too.

## Customer flow Phase 1 (2026-12-09)

Approved scope: negotiable prices, previous balance on a new bill, credit
limits, card payments at launch, business phone on the public page, email +
WhatsApp receipts (SMS deferred), stock deducted at invoice issue, and customer
email collected. Staff-to-location assignment and the "later" location ideas
stay deferred.

- [x] Customer model, CRUD, search, balances, soft delete; email and pricing profile.
- [x] Invoice model with token hash, tenant number sequence, item price snapshots.
- [x] Server-owned pricing: customer profile + quantity breaks + negotiated override.
- [x] Stock deducted from the issuing location once (`stockAppliedAt`); void restores it.
- [x] Optional previous balance carried into the bill.
- [x] Credit-limit block with owner-only, reasoned override.
- [x] Public no-login bill page at `/pay/:token` plus Paystack checkout (card/transfer).
- [x] Webhook reconciliation by unique Payment reference; amount and currency checked.
- [x] Cash/manual payment recording; oldest-open-invoice allocation; surplus as credit.
- [x] Customer link rotation; WhatsApp share text.
- [x] Dashboard pages: customers list/add/detail, invoices list/new/detail.
- [x] Per-product reorder point override.
- [x] Pure invoice math tests (totals, allocation, price breaks, status).
- [x] Verify server typecheck/tests (60/60) and client lint/build.

### Review

- Prices and totals are computed only on the server; the client preview is
  advisory.
- One-time account numbers per bill need a provider that supports dynamic
  virtual accounts; the current checkout is Paystack's hosted page.
- Two concurrent webhook deliveries for the same reference could both pass the
  status check; Paystack retries are sequential in practice. A claim-and-retry
  guard is the next hardening step.
- The public checkout POST has no CSRF token; it only creates a pending payment
  and is rate-limited.

## Invoice receipts (2026-12-10)

- [x] Receipt email queued on every successful payment (webhook or manual) when the customer has an email; includes amount, remaining balance, date, and the bill link.
- [x] Public bill page shows the last successful payment as a printable receipt (amount, date, reference) with `@media print` styles.
- [x] Best-effort delivery: a receipt failure never undoes a recorded payment.

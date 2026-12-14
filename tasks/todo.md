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
- [x] Client `npm run lint` — the earlier `react-refresh/only-export-components` error in
  `src/components/ui/button.tsx` was fixed; lint is clean (re-verified 2026-12-12).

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
- [x] Customers, invoices (with credit balances and allocation), Paystack payment matching,
  WhatsApp/receipt sharing, and public pay links all shipped after this entry was written.
- [ ] Still unimplemented from `PRD.md`: one-time/virtual account numbers, offline sale capture,
  SMS delivery, and sales-velocity forecasting. See `Guide.md` → "Not yet implemented from
  `PRD.md`" for the maintained list.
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

## Upstash Redis rate limiting (2026-12-10)

- [x] Upstash MCP + skills installed for OpenCode (global config).
- [x] Upstash Redis database `ownashop` created in eu-west-2 (`enhanced-penguin-252041.upstash.io`).
- [x] Lua increment script verified against the real database via the Upstash MCP.
- [x] `@upstash/redis` installed; `UpstashRateLimitStore` implements the express-rate-limit Store.
- [x] Middleware prefers Upstash when `UPSTASH_REDIS_REST_URL`/`UPSTASH_REDIS_REST_TOKEN` exist, else MongoDB.
- [x] REST URL/token are in `server/.env` (confirmed 2026-12-12); rate limits and the cache use
  Upstash.
- [x] Server typecheck and tests (60/60); production audit 0.

### Notes

- Credentials were deliberately not fetched into the chat. Get them from the Upstash console
  (database -> REST API) or ask me to print them once.

## Redis cache migration (2026-12-10)

- [x] `libs/cache.ts` rewritten for Upstash Redis (same helper API; raw strings via
  `automaticDeserialization: false`).
- [x] Cache keys are tenant+role scoped (`:t:<tenantId>:<role>`) to prevent cross-tenant leaks;
  `cacheMiddleware` must be mounted after `requireTenant`.
- [x] `flushCache` now SCANs and deletes only `ownashop:v1:*` keys.
- [x] Wired `GET /v1/stores` (namespace `stores`) and `GET /v1/products` (`products`) at 60s.
- [x] Generation bumps on every store writer and on product writes, transfers, adjustments,
  counts, and invoice issue/void.
- [x] Removed memjs, `MEMCACHIER_*` from keys/docs/env, and the old client; `.env` cleaned.
- [x] Server typecheck, tests 60/60, production audit 0.

### Decisions

- Only stores and products lists are cached. Customer/invoice/auth responses stay uncached
  until cross-collection invalidation is designed.
- Role is part of the key because some tenant responses vary by role; correctness over hit rate.
- A 60s TTL bounds staleness if a writer ever forgets to bump the generation.

## Upstash Workflow orchestration (2026-12-10)

- [x] `workflows/client.ts`: trigger/cancel helpers; no-op when QStash is unconfigured.
- [x] Trial lifecycle workflow (2-day reminder, close at end, re-reads state).
- [x] Payment-failure dunning workflow (day 1/3/5 reminders while past_due).
- [x] Invoice reminder workflow (day 3/7, records a timeline event).
- [x] Express endpoints under `/workflows`, mounted with a 503 guard when unconfigured.
- [x] Triggers wired: trial start, payment-failed webhook, invoice issue; cancel on payment.
- [x] Subscription/Invoice run-id fields; four new email templates + service methods.
- [x] Pure decision helpers in `libs/workflow-logic.ts` with 4 unit tests.
- [x] Env keys documented (`QSTASH_*`, `PUBLIC_API_URL`).

### Verification

- Server typecheck exit 0; `npm test` 64/64.
- Smoke test with the QStash dev server (`QSTASH_DEV=true`): a workflow was
  triggered and both steps ran (`wfr_... ran steps one, two`).
- The real `/workflows` router imports cleanly and exposes 3 handlers.

### Pending

- [ ] Add QStash credentials + `PUBLIC_API_URL` to `server/.env` (the owner will supply them).
- [ ] Production end-to-end run after deployment (the endpoint must be publicly reachable).
- [ ] Optional: QStash schedules for the existing cron endpoints.

## Payments API for the dashboard (2026-12-10)

Server first; the client page comes later.

- [x] `GET /v1/payments`: paginated list, search (reference/invoice/customer), status,
  provider, date range, and a tenant-wide summary.
- [x] Summary metrics for the cards: today (count + kobo), this month, all-time collected,
  succeeded/pending/failed counts.
- [x] `GET /v1/payments/:paymentId`: full detail with invoice, customer, business, and
  receipt actions (PDF URL, public bill URL, WhatsApp share text/URL).
- [x] `GET /v1/payments/:paymentId/receipt.pdf`: streamed A5 PDF receipt (pdfkit).
- [x] Zod query/param schemas, routes mounted, docs updated.
- [x] Server typecheck, tests 67/67, production audit 0.

### Client contract (next)

- [x] Cards: Payments today (count + amount), This month, All-time collected, Pending.
- [x] Filters: search, status, method, date range; pagination via the shared DataTable.
- [x] Detail: payment facts, invoice/customer/business, and Copy link / WhatsApp / Download PDF
  actions using `receipt.*`.
- [x] Routes registered with SEO (`/dashboard/payments`, `/dashboard/payments/:paymentId`).
- [x] Client typecheck, lint, and build pass.

### Notes

- Dates use the server's local timezone for "today"; revisit if the deployment region matters.
- The PDF uses "NGN" because the built-in PDF fonts lack the naira glyph.

## Bank transfer payments + payout account (2026-12-11)

- [x] Tenant `payoutAccount { bankName, bankCode?, accountNumber, accountName }`.
- [x] Owner-only `PATCH`/`DELETE /v1/tenant/payout-account`.
- [x] Public bill page shows the account, amount, and invoice-number reference.
- [x] Invoice email shows the account as an alternative to checkout.
- [x] Payment Methods settings form (owner) + read-only for members.
- [x] Dashboard setup checklist marks "Add payout bank account" done once set.
- [x] Invoice payment note reminds owners to confirm only after the money lands.
- [x] Server typecheck + tests 64/64; client typecheck, lint, build pass.

### Notes

- Manual confirmation stays the existing audited "Record a payment" action; Ownashop
  never marks an invoice paid from a screenshot.
- Paystack account-name resolution was not added (it needs a bank-code list UI);
  it is the next refinement.

## Dashboard period switch (2026-12-12)

Day/week/month toggle from Figma `3854:9639` driving real data, not a visual-only control.

- [x] `payment-metrics.ts`: Lagos-calendar window helpers (`getRangeWindow`, `getRangeSeries`,
  `getRangeBucketKey`, `getRangeCurrentKey`) with fixed `Africa/Lagos` offset (no DST).
- [x] `GET /v1/payments/summary?range=today|week|month`: range total/count, previous-window total,
  per-provider split, and 4-8 series buckets; one aggregation shifted by the Lagos offset.
- [x] Trimmed the now-unused `last7Days`/`todayByProvider` fields (and their extra aggregation)
  from the payments list summary.
- [x] Client `SegmentedControl` (Base UI ToggleGroup, 44px targets, `data-pressed` styling).
- [x] Dashboard reads `?range=` from the URL, defaults to `today`, updates with `replace: true`.
- [x] Sales hero, trend chart, and payment-method split all follow the selected period; balances
  (`Money owed to you`, `Paid so far`) stay period-independent.
- [x] Tests: `payment-metrics.test.ts` covers windows, series labels, bucket keys, clamping.
- [x] Server typecheck exit 0, `npm test` 73/73; client typecheck, lint, build pass.
- [x] Compared the endpoint against raw Mongo sums for a real tenant: today/week/month totals,
  series sums, and provider sums match exactly.

### Notes

- "Week" is the Lagos calendar week starting Monday; "Month" is the calendar month. Both compare
  with the same elapsed length of the previous period, so a half-finished period is not judged
  against a full one.
- Sub-midnight payments now bucket by Lagos midnight; the legacy list summary still uses the
  server's local midnight for `todayKobo`.

## Money-correctness pass (2026-12-12)

Two deferred items: duplicate webhook crediting and "today" meaning two different days.

- [x] **Webhook double-credit guard.** `processInvoicePaymentEvent` now takes a claim lease before
  touching money: `findOneAndUpdate` on `{ _id, status: "pending" }` where no live
  `claimExpiresAt` exists, writes `claimToken`/`claimExpiresAt` (+2 min), allocates, then marks
  `succeeded` and clears the lease. A delivery that loses the race, or a repeat after success,
  finds a non-pending payment and returns.
- [x] `Payment` model gained `claimToken` and `claimExpiresAt` (no new index needed; the match is
  on `_id`).
- [x] **One definition of "today".** The payments list summary (`todayKobo`/`todayCount`/
  `monthKobo`) now uses `startOfLagosDay`/`startOfLagosMonth` instead of the server's local
  midnight, so it agrees with the dashboard on any host timezone. The process-timezone
  `startOfDay`/`startOfMonth` helpers were deleted.
- [x] Tests updated for the Lagos helpers (`startOfLagosDay`, `startOfLagosMonth`); the old
  process-timezone tests removed.

### Verification

- Server typecheck exit 0, `npm test` 73/73.
- Race proof (`npx tsx` scratch script, deleted after use): three overlapping
  `processInvoicePaymentEvent` calls for one reference produced `amountPaidKobo: 50000` on a
  50,000-kobo invoice, `status: "paid"`, exactly one `payment` event, `paymentStatus:
  "succeeded"`, lease cleared, and a fourth call changed nothing.
- `GET /v1/payments` still returns 401 without a session; server health 200.

### Also cleaned up

- [x] Stale todo entries closed: client lint blocker (now passing), Upstash env (already in
  `server/.env`), and the "broader PRD features" line, which still listed customers, invoices,
  payment matching, WhatsApp sharing, and public pay links — all shipped.
- `Guide.md` documents the claim lease and the Lagos-midnight summary.

### Still open (needs a decision, not code)

- **Nothing schedules the cron endpoints in production.** `QSTASH_TOKEN` is absent, so
  `workflows/client.ts` no-ops and trial/dunning/invoice reminders, low-stock alerts, the upload
  sweep, and the email backstop never run. Blocked on the hosting choice.

## Sales velocity + run-out estimates (2026-12-12)

Slice A of the PRD low-stock forecasting. "Sold" means issued, non-void invoice line items
(decided with the owner), which matches the stock deduction already in place.

- [x] `libs/sales-velocity.ts`: velocity + days-of-stock-left maths and the alert rule, as pure
      functions with tests.
- [x] `GET /v1/products/:productId/sales` returns `velocity` (overall and per location) using
      invoice items in a 30-day window; new products use their real age, not 30 days.
- [x] Store gains `leadTimeDays` (default 7) with a location-settings input.
- [x] `/cron-low-stock` alerts when stock runs out within the location's lead time, or when it has
      no sales history but sits under the threshold.
- [x] Product page shows "about N days left" per location with an honest "not enough sales yet".

### Verification

- Server typecheck exit 0; `npm test` **82/82** (9 new velocity tests, wired into `npm test`).
- Client `tsc -b --noEmit`, `lint`, and `build` all exit 0.
- Live route check: `GET /v1/products/:id/sales` returns 401 without a session (registered).
- End-to-end data check (throwaway script, deleted after use): three backdated invoices for a real
  product (6 units in stock) produced `basis: "velocity"`, `unitsSold: 16` (15 synthetic + the one
  real sale), `perDay 2.29`, `daysOfStockLeft: 2` — matching the raw invoice sum and stock rows.
  A product with a single sale correctly reported `too_few_sales` and no run-out estimate.
- Schema check: `leadTimeDays` defaults to 7 on create, accepts 14, rejects 0 and 400 on update.

### Notes

- The alert needs a rate, not a guess: fewer than 3 units or less than 7 days of history keeps the
  old threshold rule and says so in the email.
- Run-out is rounded **down**, so a trader is warned early rather than a day late.
- Emails still fire at most once per product per day (`lastLowStockAlertAt`).
- The cron fetches units sold for every product/location in one aggregation, not one query per
  product.

### Open

- The product page banner needs a browser pass (needs a logged-in session).
- Suggested transfers and the location sales-performance table (Slice B) still read only the
  threshold today.

## Slice B: suggested transfers + location performance (2026-12-12)

- [x] Extract the per-product/location sales aggregation into `services/sales-velocity.service.ts`
      and reuse it from the low-stock cron.
- [x] `GET /v1/transfers/suggestions`: for each product, a location that will run out inside its
      lead time gets a suggested move from a location with surplus stock.
- [x] `GET /v1/stores/:storeId/performance`: 30-day units/revenue, previous period, daily series,
      at-risk count, and top products with velocity and days of stock left.
- [x] Client: suggestions card on the transfers page (prefills the move-stock form), performance
      section on the location page.
- [x] Tests for the suggestion picker maths, typechecks, lint, build, and a real-data check.

### Verification (Slice B)

- Server typecheck exit 0; `npm test` **86/86** (4 new `planRebalance` tests: surplus selection,
  no self-source, no double-promising, no suggestion when covered).
- Client typecheck, lint, and build exit 0.
- Live routes return 401 without a session (`/v1/transfers/suggestions`,
  `/v1/stores/:id/performance`); server health 200.
- Browser (logged in as the dev owner) confirmed the Rebalance card with a real seeded move
  ("Move 10 pieces from Onipanu (100 in stock) to Jaaga Warehouse (4 left, restock takes 7 days)"),
  its prefilled move-stock URL (product, from, to, quantity all populated), and the Sales
  performance section on the location page. Seed data was deleted afterwards.
- The location stock table's run-out column now shows "No sales" / "Not enough sales" / "N days
  left" from the same payload instead of a hardcoded "Unavailable".

### Notes (Slice B)

- Suggestions are hints only: nothing is moved automatically, and the owner reviews the
  prefilled form. The source keeps its own threshold in reserve.
- `planRebalance` lives in `libs/sales-velocity.ts` so the picking rules are testable without a
  database; the service only joins names.
- The performance endpoint returns every stocked product (not just sellers) so run-out labels are
  honest for products with no sales; the client shows the sold ones in the table.

## Routing performance pass (2026-12-12)

All five recommendations from the route-tree review, verified in the running app.

- [x] Detail-route loaders in `client/src/routes/loaders.ts` (`ensureQueryData`, failures
  swallowed): product view, product add/edit, invoice, payment, customer, transfer, location.
  The location's ad-hoc products query moved to `getProductsForStoreQuery` so the loader and
  page share one key.
- [x] Vendor code splitting (`react`/`router`/`query` groups) in `client/vite.config.ts`.
- [x] Intent prefetch: the sidebar already used `prefetch="intent"` (my earlier "no prefetch
  API" claim was wrong); the mobile drawer now uses `prefetch="viewport"`.
- [x] Pathless `DashboardErrorBoundary` inside `/dashboard`, unused `sessionMiddleware` deleted,
  `routes` typed as `RouteObject[]` (the cast was unnecessary).
- [x] Query `staleTime` raised from 10s to 30s.
- [x] `nativeButton={false}` on the remaining anchor-rendering Buttons (invoice, payment,
  customer detail) so the Base UI console warnings are gone.

### Verification

- Entry chunk fell from 534 KB raw / 163 KB gz to 245 KB / 73 KB gz; React, Router, and Query
  are separate cached chunks (218/98/66 KB raw).
- Cold-load cost measured from `index.html` modulepreloads + entry: ~303 KB gz with groups vs
  ~296 KB without (+~7 KB, 2.4%) for much better repeat-visit caching.
- Client typecheck, lint, build exit 0; the chunk-size warning is gone.
- Browser: dashboard, product view, invoice, payment, customer, location, settings all render;
  a temporary `throw` in a page component showed the boundary message with the sidebar and
  header still present, then was reverted.

## 404 catch-all (2026-12-12)

- [x] `client/src/routes/not-found.tsx`: friendly 404 with actions that adapt to context
  (home/login outside the app, back to dashboard inside it).
- [x] Root `path: "*"` plus a `*` inside the dashboard shell (inside the error boundary wrapper).
- [x] `SeoMeta.noindex` renders `<meta name="robots" content="noindex">`; both 404 routes use it.
- [x] ErrorBoundary still handles thrown errors; the catch-all handles unknown URLs only.
- [x] Verified in the browser: `/this-page-does-not-exist` shows the standalone page (title
  "Page not found | Ownashop", noindex present); `/dashboard/typo-page` keeps the sidebar and
  offers "Back to dashboard".
- [x] Client typecheck, lint, build pass.

## Role explainer on the team page (2026-12-12)

- [x] Collapsible "What each role can do" (native `<details>`/`<summary>`) shown to every role,
  summarizing owner/manager/staff in three lines instead of a separate page.
- [x] Copy states the server enforces the rules and the app only hides unusable controls, so it
  can't be mistaken for a security boundary.
- [x] Verified expanded content in the browser; client typecheck, lint, build pass.

## Help and support page from Figma (2026-12-12)

Figma node `2780:21157` (file `kiXkjpWbSdNvMVaAw7Qxu3`), adapted to Ownashop (DM Sans/hex values
mapped to the project's fonts and tokens).

- [x] `/dashboard/help` with header, search, topic accordions, support card, and privacy link.
- [x] Seven topics tailored to the app: getting started, invoices and credit, payments and
  receipts (incl. fake alerts and the no-double-credit guarantee), stock and transfers
  (adjustment vs count, run-out estimates, rebalance suggestions), billing, team roles, and
  account/data.
- [x] Search filters topics and questions; no match shows a helpful empty state.
- [x] Sidebar Support group with a Help link; drawer picks it up automatically.
- [x] Support is email-only per the owner's decision (`SUPPORT_EMAIL` in `lib/constants.ts`), with
  a "speed things up" card instead of an invented phone number.
- [x] `/privacy` page from `PRIVACY.md`; the register screen now links to it. Terms of service
  is deferred until legal copy exists.
- [x] SEO handle and `noindex` not needed (real page). Verified in the browser at desktop and
  390px: topics open, search returns filtered results, privacy page and settings/account route
  render. Client typecheck, lint, and build pass.
- Update (same day): the owner supplied a support phone (+2348090909090), so the Help page now
  pairs the email card with a `tel:` call card; the tip moved below the cards.

## Auth migration to Better Auth (2026-12-12)

Pre-launch, so all sessions are invalidated at cutover. Full organization adoption (no hybrid).
Approved defaults: one business per user, keep the 6-digit OTP screen, keep owner/manager/staff
role names and permissions, keep blocked records for removed members, migrate first and add 2FA
as a separate step.

### Plan

- [x] Phase 0: auth baseline tests; dry-run migration report against the real DB (read-only).
- [x] Phase 1: install better-auth (server + client); `config/auth.ts` (Mongo adapter on the
      existing DB, bcrypt cost 12, trusted origin, Upstash rate limiting, organization plugin with
      owner/manager/staff access control, additional fields for phone/onboarding/suspension and
      tenant sequences/payout account).
- [x] Phase 2: idempotent migration script preserving ObjectIds: `user` <- users, `account`
      (credential password) <- users, `organization` <- tenants, `member` <- users.tenantId/role,
      `invitation` <- tenantinvites. Old collections untouched (rollback = revert code).
- [x] Phase 3: mount handler before `express.json`; compatibility middleware fills
      `req.session.userId` and `req.tenant` from Better Auth so controllers keep working; rewrite
      auth/team/invite services onto Better Auth APIs.
- [x] Phase 4: kept the existing client untouched by preserving the `/v1/auth` contract (no
      `authClient` needed); Better Auth's own handler is available at `/api/auth` for future use.
- [x] Phase 5: cutover (drop express-session and old auth fields), role matrix check, full test +
      browser verification.
- [ ] Phase 6: optional 2FA plugin after the migration is stable (not started).

### Verification (auth migration)

- Migrated the dev database: 1 user, 1 tenant, 0 invites; a second run reported all matches and
  no changes (idempotent).
- End-to-end over HTTP with a throwaway account: register `201` → login `200` (session cookie
  forwarded) → `/me` returns the tenant id, `owner` role and business name → OTP verify `200`
  (emailVerified becomes true) → forgot password `200` → reset `200` → new password logs in,
  old one is `401` → logout `200`, `/me` afterwards `401`.
- Real account: signed in through the client with the owner's credentials and reached the
  dashboard; team page lists the owner from the `member` row.
- Invitation flow (service level, throwaway data): invite created, token read from the queued
  email, peek returned the business/role, a new account accepted it as `staff` in the right
  tenant and received a signed-in response. All test rows deleted afterwards.
- The first attempt failed for migrated users: Better Auth stores reference fields as ObjectIds
  and joins on them, so string ids in `account.userId`/`member.*` broke sign-in. The migration and
  Mongoose models now use ObjectIds (with string-tolerant filters for idempotency).
- Server typecheck exit 0, `npm test` 86/86; client typecheck, lint, build exit 0 (client code did
  not need changes).

### Notes

- `Tenant` stays the business profile (payout account, sequences). Better Auth's `organization`
  has the same `_id`, and `member` is the membership source of truth.
- Old `users`, `tenants` membership fields, `tenantinvites`, and express-session `sessions` are
  kept for rollback; remove them after a soak.
- Login lockout was replaced by Better Auth rate limiting + the existing per-IP strict limiter.

## Legacy auth cleanup (2026-12-12)

- [x] Exported the legacy `users`, `tenantinvites`, and express-session `sessions` collections as
      Extended JSON to the local temp folder, then dropped them.
- [x] Deleted `models/user.model.ts`, `models/tenant-invite.model.ts`, the one-time
      `migrate-auth.ts` and `migrate-tenants.ts` scripts, and the `migrate:tenants` npm script.
- [x] Removed the unused `SESSION_MAX_AGE` env key from the config spec and `.env.example`.
- [x] Updated Guide, README, and the staging smoke test; server typecheck and 86/86 tests pass.

## Env naming cleanup (2026-12-12)

- [x] Renamed `SESSION_SECRET` → `INVOICE_TOKEN_SECRET` (it signs invoice link HMACs, not
      sessions) in `config/keys.ts`, `libs/invoice-token.ts`, `.env`, `.env.example`, Guide,
      README, and AGENTS. The secret value is unchanged, so existing invoice links still work -
      verified by fetching an invoice's `payUrl` and getting 200 from `/pay/:token`.
- [x] Server typecheck exit 0, 86/86 tests, server health 200.

## Google sign-in (2026-12-12)

- [x] Better Auth `google` provider from `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` (registered
      only when both exist), `prompt=select_account`.
- [x] `GET /v1/auth/providers` returns `{ google }`; the login and register screens show
      "Continue with Google" only when configured.
- [x] Client `authClient` (`better-auth/react`) and the Vite proxy rule that keeps `/api/auth`
      instead of stripping `/api`.
- [x] First Google sign-in creates the organization, owner member row, and Tenant via an
      `account.create.after` hook (idempotent for invited/returning users).
- [x] Verified: providers flips with the env values, the button appears/disappears accordingly,
      and with temporary fake credentials the flow redirected through
      `/api/auth/sign-in/social` to `accounts.google.com` (fake credentials then removed).
- [x] Owner action: OAuth client created, credentials in `server/.env`, redirect URI
      `http://localhost:3800/api/auth/callback/google` registered. Verified the real Google
      consent screen loads (client id and redirect URI accepted).
- [ ] Complete one signed-in Google round trip in a browser (needs a human Google login).

## Notifications and sidebar/drawer badges (2026-12-12)

- [x] `GET /v1/notifications`: state-derived items (stock attention, transfers needing action,
      overdue invoices, billing/trial), each with `navKey`, count, tone, and href.
- [x] Client query with 60s stale time, invalidated by product/stock/transfer/invoice/subscription
      mutations.
- [x] Badges in the sidebar (count expanded, dot collapsed) and drawer; navbar bell replaced with
      a dialog listing the same items.
- [x] Verified in the browser: "1 product needs stock attention" appears in the bell dialog,
      Products shows badge 1 in the drawer and sidebar; collapsed sidebar exposes
      "Products, 1 pending" as its accessible name.
- [x] Server typecheck + 86/86 tests; client typecheck, lint, build pass.

## Persisted notification inbox (2026-12-12)

- [x] `Notification` model (tenant-scoped rows, per-user `readBy`) with 90-day retention and
      tenant-deletion cleanup.
- [x] Producers: invoice payments (manual and Paystack webhook) and accepted team invitations.
      Best-effort: a notification failure never fails the action.
- [x] `GET /v1/notifications/inbox` (page/limit/unread), `PATCH /:id/read`, `PATCH /read-all`,
      with the same derived attention list still at `GET /v1/notifications` for badges.
- [x] Navbar dialog shows "Needs attention" (derived) and "Recent" (stored, unread styling,
      relative time, mark-all-read, per-item read on open).
- [x] Verified in the browser with a seeded payment notification: bell read
      "Notifications (1 unread)", the item appeared under Recent, and Mark all read cleared the
      unread state (bell back to "Notifications"). Seed row deleted afterwards.
- [x] Server typecheck + 86/86 tests; client typecheck, lint, build pass.

### More notification producers (2026-12-12)

- [x] Transfers: dispatched ("N × product on the way"), received (with damaged/missing detail),
      and cancelled.
- [x] Subscription: payment received (guarded by the already-succeeded check so webhook retries
      cannot duplicate it) and payment failed (guarded by the conditional status transition).
- [x] Server typecheck exit 0, 86/86 tests. Producer paths are exercised by their real flows;
      the inbox/read path was already verified in the browser.

## Notifications: closing the review gaps (2026-12-12)

All six gaps from the notification audit.

- [x] Load more: the inbox uses `useInfiniteQuery` (20 per page) with a Load more button.
- [x] Dedupe: optional `dedupeKey` with a partial unique index; producers pass stable keys
      (payment id, transfer id, subscription reference, invite+user, week for low stock).
- [x] Tests: stock attention rules extracted to `libs/stock-attention.ts` with 6 unit tests
      (out, low, reorder point override, damaged rows, no rows, summary). `npm test` now 92.
- [x] History producers: `/cron-notifications` writes one row per overdue invoice and one
      low-stock row per product per ISO week, both deduplicated.
- [x] Dismiss/clear (`dismissedBy`, per user), mute preferences (5 categories), and 60-second
      polling for near-real-time updates.
- [x] Role visibility: `audience: owner` for billing rows, filtered for staff/managers in the
      inbox and the derived attention list.
- [x] Verified: dedupe writes 1 row; owner sees owner-only rows and staff does not (unread 2 vs
      1); muting stock hides its row and drops the unread count; cron runs twice without
      duplicates; browser check covered 23 seeded rows, Load more, dismiss, mute, and Clear all;
      seed data and preferences were removed afterwards.

### Notes

- Muting affects history and unread counts only; operational badges stay honest.
- Dismiss/read state is per user via arrays, so no row fan-out.
- The cron needs scheduling alongside the other cron endpoints (nothing schedules crons in
  production yet).

## SSE live notifications (2026-12-12)

- [x] `GET /v1/notifications/stream`: content-free `notifications`/`revoked` events, 25s
      heartbeats, session/membership revalidation every 5 min, cleanup on close.
- [x] MongoDB change-stream fan-out (one cursor per process, lazy start, resume token,
      reconnect) since Upstash REST cannot hold pub/sub subscriptions.
- [x] Client `useNotificationStream` in the dashboard layout invalidates the notification
      queries; 60s polling remains the fallback.
- [x] Verified: change streams deliver on this Atlas cluster; curl on an isolated instance
      received the event; EventSource through the Vite proxy received it too; the bell changed
      to "Notifications (4 unread)" with no reload; no session gets 401.
- [x] Fixed on the way: Better Auth reference fields are ObjectIds, so the registration path that
      inserted a member with a string `userId` was corrected (it broke tenant resolution for new
      sign-ups).
- [x] Test account, probe notifications, and helper scripts removed; server 92/92 tests,
      typecheck, client typecheck/lint/build pass.

### Gotcha

- EventSource silently drops a named event without a `data:` line. Always send
  `event: name\ndata: {}\n\n`.

# UI makeover - warm-professional (started 2026-12-12)

Owner-approved direction: keep Ownashop's warm green/cream character, tighten it into a polished enterprise system. Public landing page is out of scope (future date).

## Phase 0 - Evidence & inventory

- [x] Desktop browser pass (1280x900) over dashboard, products, invoices, customers, payments, transfers, locations, settings.
- [x] Paced mobile spot-check (390x844) of dashboard, invoices, products, customers, and invoice detail: all render, no sub-12px text, no horizontal overflow, no rate-limit errors.
- [x] Auth login and 404 checked at 390x844: render, single `h1` after the auth-layout fix, no overflow, no sub-12px text.
- [x] 200% zoom proxy (640px width): auth login and invoices dashboard both render with no overflow and no sub-12px text.
- [ ] Onboarding browser check remains.
- [ ] Inventory shared components and states (loading / empty / error / locked).
- [x] Findings recorded here; scope confirmed with the owner before code changes.

### Phase 0 findings (2026-12-12, desktop 1280)

- No horizontal overflow on any audited route.
- Touch/click targets: 21-26 of 24-38 interactive elements per screen are under 44px in at least one dimension (worst: payments 26/32, dashboard 23/37).
- Competing radii on the same screen: 14, 18, 22, 24, 30, and 32px all appear across screens; no single card language.
- `locations`: six text nodes at 11.2px - below the project's own 12px floor.
- `transfers`: one heading-level skip and one image without alt text.
- `help`: measurement inconclusive (rate-limited).
- Source scan: 25+ arbitrary display sizes (`40px` x7, `54px` x5, `34px` x3, `44px`, `3.375rem`...), 11 uses of `text-[0.7rem]`, ~10 near-duplicate hex colors, and a purple glow shadow on the green progress bar (`progress-bar.tsx:49`).
- Impeccable deterministic detector on `client/src`: 0 findings (pattern rules only; it does not judge layout).
- Screenshots cannot be visually inspected in this environment, so the audit is DOM-measured rather than eyeballed.

## Phase 1 - Foundations

- [x] Warm-neutral ink ramp defined (`--color-ink-*`) alongside the existing aliases; purple glow removed from `progress-bar.tsx`.
- [x] Type scale defined as role tokens (`--text-micro` … `--text-display-lg`) with line heights and a 12px floor; documented in `DESIGN.md`.
- [x] Radius roles documented: controls `rounded-xl`, cards/overlays `rounded-2xl`, pills only for badges/status; `rounded-3xl` retired for new cards.
- [x] Spacing rhythm documented: 4px grid, card padding `p-5 sm:p-6`, section gap `space-y-5`.
- [x] Elevation tokens added: `--shadow-card`, `--shadow-overlay`; borders remain the default structure.
- [x] Every new token documented in `DESIGN.md` and defined in `index.css`.
- [x] Audit defects fixed: 11.2px text on locations, heading skip on transfers.
- [ ] Migrate remaining screens off near-duplicate hexes and arbitrary sizes (continues in Phase 3, screen by screen).

## Phase 2 - Component language

- [ ] Button hierarchy, inputs/selects, card variants, status badge, money display, table, page/section headers, empty state, skeleton, dialog, toast, filter bar.
- [ ] Dev-only component gallery route showing every state.

## Phase 3 - Pilot then propagate

- [x] Rebuild the invoices list as the reference screen.
- [x] Shell batch: single page `h1` (the navbar business name is now a `<p>`), 44px sidebar links and sign-out button, navbar type roles.
- [x] Products list: header visible at every width (was `hidden lg:flex`), three mixed-tone hero cards replaced with quiet `StatBlock` tiles (stock value, running low, locations), controls unified at `h-11 rounded-xl`, page rhythm `space-y-5`.
- [x] Shared `StatBlock` primitive (`components/ui/stat-block.tsx`); invoices list now imports it instead of a local copy.
- [x] List/table screens: customers, payments, transfers, locations (products and invoices done earlier).
- [x] Detail pages: payment, customer, product, invoice (shared status maps + timeline), location and transfer (mechanical pass: radii, type floor).
- [x] Auth screens (login/register): type scale on the shared tokens, 44px actions, brand colors instead of muted grays.
- [x] Settings shell header on the shared title treatment.
- [x] Tokenization sweep across the remaining forms (invoice builder, move-stock, settings pages, onboarding, customer form): `rounded-3xl` → `rounded-2xl`, `text-xs`/`text-sm` → role tokens.
- [x] Deeper pass on the big forms: product form title on the scale and radii unified, invoice builder header always visible, onboarding step titles on the scale.
- [x] Invoice builder controls: 44px add-item/remove-item/setup/submit buttons, 44px checkbox rows, summary type roles.
- [x] `FormBox` primitive standardized: 44px inputs, `rounded-xl`, label/error on the type scale, OTP slots on the radius, 44px password toggle.
- [x] Settings profile and shared table pagination: 44px controls, section title and metadata on the type roles.
- [x] Remaining hidden headers (customers/add, products/add) made responsive; page rhythm unified on the last three screens; invoice product field spans the row.
- [x] Summary cards carry restrained color again (StatBlock tones) after owner feedback: brand, warm, healthy, low, neutral.
- [ ] Multi-column field grouping across forms (pending).
- [ ] Each batch: lint + build + viewport checks; no behavior changes mixed in.

### Pilot notes (2026-12-12)

- Invoices list: page title now visible on mobile (was `hidden md:block`), three loud tinted stat cards replaced with quiet bordered stat blocks, shared `INVOICE_STATUS_*` maps in `lib/status.ts` (list + detail), 12px floor, `rounded-2xl` table wrapper.
- Verified in the browser: summary values correct, table radius 18px, zero sub-12px text, no horizontal overflow at 1280 and 390.
- The running Vite dev server went stale mid-session (served old modules after edits); it was restarted before verification. This matches the existing "suspect stale code first" lesson.

## Phase 4 - Flow and copy polish

- [ ] Invoice issue -> share -> payment -> receipt feedback.
- [ ] Trader-first status language.
- [ ] Standard error / permission / subscription-locked states.

## Phase 5 - Verification and governance

- [ ] Per-screen checklist: contrast, focus order, keyboard, 44px targets, long names, naira amounts, empty/error, 200% zoom.
- [ ] CI guard for banned patterns (arbitrary type sizes, raw hex, `rounded-3xl` cards, sub-12px text).
- [ ] Decisions and lessons recorded in `.agents/memory/`.

## Rate limits were too aggressive (2026-12-13)

- [x] Cause: 100 requests / 15 min for all of `/v1`, keyed by IP because the limiter runs before
      the session is resolved; the SPA, polling, and SSE reconnects share one bucket.
- [x] Raised production limits (global 600, auth 20, uploads unchanged) and made development far
      more generous (10,000 / 1,000 / n × 20) so local testing is not throttled.
- [x] Cleared the persisted Upstash counters; response headers now report the new limits.
- [x] Server typecheck passes; Guide updated.
- [x] Follow-up: `attachAuthSession` now resolves the Better Auth session before the limiter
      (reused by `verifySession`), so authenticated traffic is keyed per user. Inspected the
      Upstash keys afterwards: `rl:global:session:<user>` for the browser and
      `rl:global:ip:127.0.0.1` for anonymous requests.

## Dark mode (2026-12-13)

- [x] Warm dark palette for semantic and product tokens in `.dark`; brand greens keep their identity.
- [x] Solid `bg-white` surfaces migrated to `bg-card` (176 across 47 files); timeline rings to `ring-card`.
- [x] Theme provider and navbar toggle, persisted in `localStorage` (`ownashop-theme`) with a pre-paint script in `index.html`.
- [x] `StatBlock` tones get dark variants.
- [x] Verified in the browser: `.dark` flips body `#101612`, text `#e9eeea`, borders `#2b3830`, cards `#161e19`, and the choice persists.
- [x] Remaining dark polish: nav chips (sidebar, drawer, mobile nav, notifications), logo contrast via a dark filter, and the public invoice page's `prefers-color-scheme` styles (print stays light).

## Onboarding browser check (blocked)

- [ ] Needs a signed-in, un-onboarded, email-verified test account. The dev session is onboarded, and the OTP step needs a real inbox, so this cannot be done with the current account alone.

## Sidebar plan card cut off (2026-12-13)

- [x] The aside used `min-h-svh`, so its scrollable links area could grow past the viewport and
      push the plan card off-screen. It is now `h-svh overflow-hidden`; the links area is
      `flex-1 min-h-0` and scrolls, and the plan card is `shrink-0`.
- [x] The active link scrolls into view (`scrollIntoView({ block: "nearest" })`) whenever the
      path changes.
- [x] Verified at 1440×640 on /dashboard/help: aside height equals the viewport, the links area
      scrolls (scrollTop 145, active "Help" visible), and the plan card keeps its full height.
- [x] Client typecheck, lint, and build pass.
- [x] Follow-up: the sidebar header (logo + collapse button) moved out of the scrolling area and
      lost its stray `fixed top-0`; it is a `shrink-0` row now. Verified at 1440×640: header top 0
      (height 60), links area scrolls beneath it, plan card bottom at the viewport edge.

## Typography consistency (2026-12-13)

- [x] `h1`–`h6` all use the heading family (was `h1`–`h3` only).
- [x] Card, dialog, and sheet titles use the title role (18px), not `text-base`.
- [x] Standalone heading-candidate comparison at `%TEMP%\opencode\type-comparison.html` (Jakarta, Bricolage Grotesque, Sora, Instrument Sans, Fraunces) - no project dependencies added.
- [x] Owner picked: Bricolage Grotesque for headings (Inter stays for body/data); Plus Jakarta Sans removed.

## Settings navigation (2026-12-13)

- [x] Underline tabs on mobile, vertical 13rem rail at md+ (sticky), active left border plus a subtle surface tint.
- [x] Billing row shows a status dot when the subscription needs attention (`none`, `pending`, `past_due`, `expired`), with an sr-only explanation; hidden for active plans.

## Product cost price and profit (2026-12-13)

- [x] `costPriceKobo` on Product (optional) plus an optional per-variant override; Zod schemas
      for create/update and variants; Mongoose fields.
- [x] Product list/detail payloads include cost; the effective variant cost is the override or
      the product cost.
- [x] Owner/manager only: controllers pass `tenant.role !== "staff"` and the service omits cost
      from list, detail, create, and update responses for staff. Verified with a script: owner
      sees 1,200,000 kobo, staff gets `undefined` for the product and each variant, and the
      staff list has no cost.
- [x] Client: cost inputs in the product form (Cost and profit section plus per-variant cost),
      the Profit column in the products table (retail profit + margin, wholesale and bulk profit),
      and the matching request types.
- [x] Browser check: a temporary ₦12,000 cost rendered "₦8,000 40% W ₦3,000 · B -₦2,000" in the
      table and both cost inputs on the edit page; the test value was removed afterwards.
- [x] Server typecheck + 92/92 tests; client typecheck, lint, build pass.

### Next

- Snapshot cost onto invoice line items at issue time for real per-sale profit.

## Products table cleanup + real invoice profit (2026-12-13)

- [x] Dropped the per-store columns from the products table (they grow with every new
      location; the location filter already covers that) and replaced them with a Stock value
      column. The mobile card now shows Profit (retail, owner/manager) and Stock value instead
      of a per-location grid.
- [x] Invoice line items snapshot `costUnitPriceKobo` at issue time (variant override or
      product cost), so later cost edits never rewrite an issued invoice.
- [x] `serializeInvoice(invoice, canSeeCost = false)` adds line cost/profit and invoice
      `profitKobo` only for owner/manager; list, detail, and create responses pass the role.
      Staff, public/customer pages, and emails therefore never receive cost.
- [x] Client: InvoiceLine/InvoiceSummary types, per-line profit and "Profit on this bill" on the
      invoice detail page.
- [x] Verified with a scratch tenant (created and deleted by the script): 2 units at ₦100 with
      ₦60 cost gave lineProfit ₦80 and invoiceProfit ₦80; changing the product cost to ₦90 left the
      issued invoice at ₦80 (snapshot intact); staff serialization returned no cost or profit.
- [x] Server typecheck + 92/92 tests; client typecheck, lint, build pass.

## Fix: "unrecognized key: costPriceKobo" when editing a product (2026-12-13)

Two separate bugs, both only on the variant path:
- [x] The client `variantRequestSchema` (used by `variantPayloadSchema`) was a strict object
      without `costPriceKobo`, so any variant cost was rejected before the request.
- [x] The variant save path builds its own payload and dropped the product-level cost entirely,
      so the general cost never reached the API.
- [x] Verified in the browser on Iphone 16 Pro: general ₦12,000 and variant ₦11,000 saved
      (1,200,000 / 1,100,000 kobo in the database), then the test values were removed. Client
      typecheck, lint, build and server 92/92 tests pass.

## Profit report (2026-12-13)

- [x] `GET /v1/reports/profit?range=today|week|month` (owner/manager only): totals (units,
      revenue, costed revenue, cost, profit, margin, distinct invoices) plus by-product (50) and
      by-customer (20) groups. Aggregated in Mongo from the invoice cost snapshots; the window is
      the Lagos calendar window shared with payments.
- [x] Uncosted lines count in revenue but not in profit or margin, and the response exposes the
      difference so the UI can say how much revenue has no cost.
- [x] Pure `libs/profit-report.ts` with 4 unit tests (margin, distinct invoice count, uncosted
      revenue, sorting). `npm test` now 96.
- [x] Client `/dashboard/reports` page: period toggle in the URL, four stat cards, uncosted
      notice, and the two tables. "Reports" was added under Money in the sidebar and drawer,
      hidden from staff.
- [x] Verified: the page renders on real data (existing invoice has no cost, so it honestly shows
      "no cost"); a scratch invoice (2 units at ₦100 with ₦60 cost + 1 uncosted unit at ₦50)
      produced profit ₦80, margin 40%, revenue ₦250, costed ₦200, 1 invoice, and `null` margin for
      the uncosted product.

## Receivables aging + CSV export (2026-12-13)

- [x] `GET /v1/customers/aging` (any team role): open-invoice balances bucketed by how overdue
      they are (not due, 1-30, 31-60, 60+) per customer and in totals, oldest-first sorting.
      Due date is the basis, falling back to issue date.
- [x] Customers page: aging section with the four buckets and the top overdue customers, shown
      only when money is outstanding.
- [x] `GET /v1/reports/export?dataset=invoices|payments&range=...` returns CSV (text/csv,
      attachment, no-store) for the selected period. Exports carry no cost or profit, so every
      team role may download them.
- [x] Reports page: "Spreadsheet export" card with Invoices CSV and Payments CSV buttons for the
      selected period.
- [x] Verified: a scratch invoice 45 days past due landed in `days31to60Kobo` (₦50) with no NaN;
      the invoice CSV returned the header plus the real INV-0001 row; the export card renders.
      Scratch data was deleted. Server 96/96 tests, client typecheck/lint/build pass.

## App usage tracking: PostHog + Sentry (2026-12-13)

- [x] Client: `lib/analytics.ts` (PostHog, production only, router pageviews, no autocapture or
      replay, named events only) and `lib/sentry.ts` (DSN-gated). Initialised in `main.tsx`.
- [x] Client events: registered, email_verified, onboarding_step_completed, product_created,
      invoice_issued, payment_recorded, invite_sent. Identify by user id + role; reset on logout.
- [x] Client errors: the root ErrorBoundary reports to Sentry with cookies/headers stripped.
- [x] Server: `config/analytics.ts` (posthog-node, production only, flushed on shutdown) and
      `config/sentry.ts` (5xx only, from appErrorHandler, request data stripped).
- [x] Server events: invoice_issued, payment_received (manual + webhook), subscription_started.
- [x] Env: optional POSTHOG_KEY/POSTHOG_HOST/SENTRY_DSN and VITE_ equivalents documented in both
      `.env.example` files; no keys required, so local dev and tests send nothing.
- [x] Privacy: `PRIVACY.md` and `/privacy` describe what is sent and what never is.
- [x] Removed a leftover `SESSION_SECRET` requirement (nothing read it after the rename); tests
      that load the keys module had started failing because of it.
- [x] Verified: server typecheck + 96/96 tests, client typecheck/lint/build, dashboard loads with
      no console errors (analytics disabled locally by design).

### Pending

- [ ] Owner action: create the PostHog project and the Sentry project, then set the keys in each
      environment. Nothing is sent until then.

## Account: profile edit, sessions, optional 2FA (2026-12-13)

- [x] `PATCH /v1/auth/profile` (name/phone; phone uniqueness 409) and an editable profile section
      on the account page (drafts fall back to the session, no setState-in-effect).
- [x] `GET /v1/auth/sessions`, `DELETE /v1/auth/sessions/:sessionId` (token resolved server-side,
      never returned), `POST /v1/auth/sessions/revoke-others`; account page lists devices with
      "This device" and Revoke, plus sign out other devices.
- [x] Better Auth `twoFactor` plugin (TOTP, issuer Ownashop) with `2fa/enable|confirm|disable|
      verify-login` endpoints. The account page shows status, a setup flow (password -> secret +
      backup codes -> 6-digit confirm), and disable with password.
- [x] Login handles `twoFactorRedirect`: the pending cookie is forwarded and the page asks for the
      authenticator code before creating the session.
- [x] Verified in the browser: the page shows the 2FA card ("Off", Set up 2FA) and three real
      sessions with no tokens in the response; a wrong password for 2FA enable returns 401 and an
      empty profile update returns the validation message. Enabling 2FA on the real owner account
      was deliberately not completed (it would lock the account behind a code I cannot generate).
- [x] Server typecheck + 96/96 tests; client typecheck, lint, build pass.
- [x] Email-based 2FA: `otpOptions.sendOTP` emails the code; `2fa/enable-email` (method "otp"),
      `2fa/send-otp` during login, and `verify-login` accepts `method: "totp" | "otp"`. Login's
      second-factor screen offers "Email me a code instead"; the account page offers "Email me a
      code instead" during setup.
- [x] Server typecheck + 96/96 tests; client typecheck, lint, build pass. Wrong password for
      email 2FA returns 401; the send-otp endpoint is handled by Better Auth (it sends to the
      signed-in user only).

## Role badges (2026-12-13)

- [x] Shared `RoleBadge` (`components/ui/role-badge.tsx`): owner gets the brand tone plus crown, every other role is neutral.
- [x] Team page drops its local `ROLE_LABELS` and three-colour map (including a raw `blue-50`/`blue-700`); navbar uses the shared badge and no longer receives `ROLE_LABELS` as a prop.
- [x] Account settings keeps the role as plain text.
- [x] 2FA setup shows a scannable QR code (`react-qr-code` rendering the `otpauth://` URI) with
      the secret kept as a manual fallback. Client typecheck, lint, build pass.

## Deployment prep (2026-12-13)

- [x] Server `start` script (`tsx src/index.ts`) and `tsx` moved to production dependencies so a
      Render deploy that omits dev deps can still boot.
- [x] `client/vercel.json` with the SPA rewrite to `index.html`.
- [x] `DEPLOY.md`: Render + Vercel + Atlas, the full env matrix, the same-site cookie decision,
      Google/Paystack dashboard URLs, cron schedules with the secret header, a first-deploy
      checklist, and rollback.
- [x] README links DEPLOY.md. Server typecheck + 96/96 tests pass.
- [ ] Actual deploy: needs the domains (subdomains of one domain, or accept the SameSite=None
      trade-off), plus the Render/Vercel/Google credentials.
- [x] Free-plan decision: no custom domain. Client `https://ownashop.vercel.app`, API on a Render
      `onrender.com` URL. Cross-site cookies now set `SameSite=None; Secure` in production
      (`advanced.defaultCookieAttributes`), Lax in development. DEPLOY.md documents the
      Safari caveat and Render cold starts.
- [x] Render service recreated as `ownashop-api` (`srv-dcfhjpq9lscs738v1m00`) with the URL
      `https://ownashop-api.onrender.com`; `BETTER_AUTH_URL`/`PUBLIC_API_URL` set to it.
- [ ] Add the production secrets in Render and push the latest code (SameSite=None cookie), then
      redeploy.
- [x] Deployed: Render `ownashop-api` live at https://ownashop-api.onrender.com (health 200,
      production, commit 388bf6c), Vercel project `ownashop` deployed to https://ownashop.vercel.app
      (`VITE_API_URL` set; deep links return 200). Login through the deployed client reaches the
      2FA screen; completing it needs the owner's authenticator code.
- [ ] Add `https://ownashop-api.onrender.com/api/auth/callback/google` to the Google OAuth client
      and set `VITE_POSTHOG_KEY` / `VITE_SENTRY_DSN` on Vercel if analytics is wanted there.

## Account routes + cn fix (2026-12-14)

- [x] Root cause of the CTA text color: `text-body` was merged as a color by `cn` and dropped `text-primary-foreground`. `cn` is now configured with the custom font sizes (`lib/utils.ts`) and every file imports it from there.
- [x] Green CTAs pass `text-white` explicitly so they stay white in dark mode.
- [x] Account shell: shared layout with header nav, centered `max-w-md` content (verify had `max-w-400`), dark-safe logo.
- [x] Verify page: heading on the scale, resend as a themed 44px outline button (was a raw light-only hex), copy on the ink ramp.
- [x] Forgot password: fixed copy that said "phone number" for an email field, heading on the scale, 44px action.
- [x] Reset password: strength meter and rule chips use theme tokens instead of `gray-300`/`gray-100`.
- [x] Verified at 390px: single `h1` at 24px, 358px content width, no overflow, no sub-12px text.

## 2FA email-code polish (2026-12-14)

- [x] Login auto-sends the email code when the account uses email codes (methods now come back
      from the login response), with a 30s resend countdown, the masked destination address and
      the 15-minute expiry in the copy.
- [x] `send-otp` refuses signed-in sessions (verified: 400, no email sent).
- [x] Backup-code fallback on the same screen (`/2fa/verify-backup`, validated as a backup code,
      not a 6-digit TOTP).
- [x] Server typecheck + 96/96 tests; client typecheck, lint, build pass.
- [x] Google sign-in works in production (verified by the owner). Fixed the post-callback redirect: a relative callbackURL resolved against the API origin, so `signInWithGoogle` now sends an absolute client URL (`a34e930`).

## Rename OjaHub -> Ownashop (2026-12-14)

- [x] Renamed product, business, and technical identifiers across 56 files (152 occurrences):
      UI copy, SEO titles, emails and PDF receipts, the public invoice page, docs, the cookie
      prefix (`ownashop.session_token`), cache keys (`ownashop:v1:`), Cloudinary folders, the
      PostHog app name, and the client package name (lockfile regenerated).
- [x] Kept legacy Cloudinary prefixes (`ojahub/products`, `ojahub/business`) accepted for
      validation and deletion, so existing images are not orphaned.
- [x] Server typecheck + 96/96 tests; client typecheck, lint, build pass; the browser shows
      "Ownashop Trader".

### Deliberately not renamed

- `DB_NAME` in `server/.env` (the live Atlas database is still named `ojahub`): renaming a
  database is a data migration, not a text change.
- `.agents/memory/` history and generated Playwright snapshots.
- The GitHub repository name (`Trader-hub`).

### Consequences

- The cookie prefix changed, so every existing session is signed out once.
- The Redis cache starts cold under the new prefix (harmless).
- New uploads go to `ownashop/...`; old assets keep their stored public ids.

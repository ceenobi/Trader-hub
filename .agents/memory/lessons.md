# Lessons

Canonical lessons and rules so the same mistakes do not recur. Append new
entries at the top with a date. See `.agents/memory/index.md`.

## Preserve versions when migrating npm lockfiles to Yarn 4; nested `.yarn` ignore patterns (2027-01-01)

- **A fresh `yarn install` from an npm repo re-resolves every semver range** (here
  80 server / 162 client packages drifted). To keep a migration behavior-neutral,
  downgrade the old `package-lock.json` to v1 (`npm install --package-lock-only
  --lockfile-version=1` in a temp dir), run `npx yarn@1.22.22 import` to create a
  Yarn v1 `yarn.lock`, then let Yarn 4 migrate it on `yarn install`; restore
  `.yarnrc.yml` afterwards because migration injects settings like
  `approvedGitRepositories: "**"` and `npmMinimalAgeGate: 0`. Only packages
  rewritten by `resolutions`/`overrides` will re-resolve.
- **A root `.gitignore` pattern `.yarn/*` is anchored to the repo root and does
  not ignore `server/.yarn` or `client/.yarn`.** Use `**/.yarn/*` (with
  `!**/.yarn/patches` etc.) for nested packages; confirm with `git check-ignore -v`.

## Staging Paystack test-mode smoke needs a test subaccount and ObjectId-aware cleanup checks (2027-01-01)

- **Paystack test mode rejects dummy settlement account details when creating a
  subaccount.** For a disposable staging smoke tenant, link only that temporary
  tenant to an existing staging test subaccount in the database, keep the test
  payout-account fallback, and confirm deletion removes the tenant; never edit
  existing tenants or production.
- **Raw MongoDB driver queries skip Mongoose casting.** Count cleanup results
  with `ObjectId` for `organizationId`, `userId` and tenant fields (not
  strings) or zero-count checks can silently miss rows; verify both records gone
  and login rejected after using the account-deletion API.

## New tenant-scoped collections must be wired into deletion/export immediately (2026-12-30)

- **Adding a tenant-scoped model is incomplete until it is in `deleteTenantData` (and `deleteUserOnly` where a user can own rows), the account export, and the `account-deletion.integration.test.ts` model list.** The test enumerates tenant collections explicitly; omitting one leaves private rows alive after "delete account" and makes `/privacy` inaccurate. Add the model to all three in the same change as the model.

## Local full-suite runs against shared Atlas need exported TEST_MONGO_URI and limited concurrency (2026-12-30)

- **`TEST_MONGO_URI=... && npm test` only sets a shell variable, so integration tests skip; use `export TEST_MONGO_URI=...` on its own line.** Also, the dev Atlas cluster is shared and has a 500-collection limit: running the full suite at default test-file concurrency can transiently exceed it (`AtlasError 8000: cannot create a new collection -- already using 501 collections of 500`) and failures skip each DB's cleanup. Run `npm run clean:test-dbs` before/after interrupted runs and use `--test-concurrency=4` (or lower) for local full-suite verification; a 21-second "pass" with 53 skipped is a red flag, not success.

## Verification tables must mirror the actual route guards and stored fields (2026-12-30)

- **When documenting a feature, read the route/model first rather than inferring from the plan summary.** Check whether reads are owner-only vs any role, and use the exact field names from the schema; otherwise `Guide.md` drifts from the code.

## Local-record support actions (2026-12-29)

- When a local replay service reconstructs an event from stored records, check
  the local payment status before treating a missing pending record as an
  error: already-processed rows should return a no-op message, while only truly
  missing/mismatched targets refuse. Also check tenant match when the stored
  webhook event carries a tenant id.
- For sparse unique fields in test fixtures (e.g. `providerSubscriptionCode` on
  `Subscription`), give each fixture a unique value; otherwise concurrent/parallel
  fixture inserts collide on the unique index with `null`.
- Support-action dialogs that need distinct copy per failure mode (dead vs
  retrying email) should override only the copy fields while reusing one
  mutation hook and form; keep the server as the authority on eligibility.
- When replaying a stored webhook event, use the verified delivery timestamp
  (`event.createdAt`) as `paidAt` rather than `new Date()`, so retries are
  deterministic and audit-safe. Never store or return raw webhook payloads or
  email content from support endpoints.
- A "local-only" admin replay must not just avoid Paystack: the existing
  payment processors also trigger QStash workflow cancellation, analytics,
  notifications, receipt email and their own audit row after the transaction
  commits. Give the processors an explicit `localOnly` option rather than
  copying their DB logic, and assert in integration tests that no email queue,
  notification or processor audit row appears.
- Conditional queue updates can miss on a concurrent state change; re-read in a
  short loop and re-evaluate dead vs retrying instead of assuming the original
  state. Also keep an invariant that requeued email rows have `maxRetries >= 1`
  because the cron due query requires `retryCount < maxRetries`.

## Vercel cancels client builds when only server/docs change — 2026-12-27

- **On the `ownashop` project the Ignored Build Step cancels deployments whose
  commit changes no client files (`CANCELED` because the ignored-build command
  exited 0), leaving the environment aliases on the last READY client
  deployment.** Do not treat a canceled deployment after docs/test/server
  changes as a deploy failure: verify the `VITE_API_URL` host in the bundle
  served by the alias, and verify Render's live commit separately. A real
  client change still needs a READY Vercel deployment on the right branch.

## Squash promotions plus immediate `main` -> `staging` sync, not merge commits — 2026-12-27

- **`main` enforces required linear history, so GitHub rejects merge-commit
  promotion PRs with 405 "Merge commits are not allowed on this repository"**
  even though repository settings allow merge commits; the branch protection
  rule is the blocker. Feature PRs and promotion PRs both squash-merge.
- A squash promotion leaves the trees equal but histories divergent, so the
  next promotion PR conflicts on any file both sides touched. The earlier
  merge-commit lesson below fixed that by requiring merge commits, which branch
  protection forbids. Instead, merge `main` back into `staging` immediately
  after every promotion (and every hotfix on `main`). That keeps `main` an
  ancestor of `staging`, so the next promotion PR's diff is clean; the temporary
  sync merge commit stays on unprotected `staging` and is flattened by the next
  squash promotion. (Supersedes the merge-commit lesson below.)

## Verify branch-scoped Vercel envs from the deployed bundle — 2026-12-27

- **A staging branch can silently keep calling the production API if the
  branch-scoped `VITE_API_URL` is missing or ignored.** After deploying a
  branch preview, fetch the public alias HTML and grep its built JS assets for
  the expected API host before calling staging verified. With
  `ssoProtection.deploymentType: "all_except_custom_domains"` (or higher),
  branch aliases are protected by Vercel Authentication; making a branch alias
  public requires either a custom branch domain or disabling project SSO
  protection, which exposes every preview URL.

## Render API service updates do not deploy — 2026-12-27

- **Changing a Render service's branch via `PATCH /v1/services/{id}` updates
  configuration only; it does not trigger a deploy even with autoDeploy on.**
  Push a commit to the newly configured branch or call the service deploy
  endpoint, then verify `/health` and the deploy history commit before testing.
  Also update the service's `CLIENT_URL` when the staging client URL changes.

## Clear cached session after password reset before navigating — 2026-12-27

- **The server revokes all sessions on reset, but the client React Query cache still
  holds the old session for its 60s staleTime.** Navigating to `/admin/login` then hit
  `adminGuestMiddleware`, which read the cached staff session and redirected straight
  back into `/admin`. After any password reset success (trader or admin form), set
  `queryClient.setQueryData(["session"], null)` (or clear the session query) before
  routing to the login page.

## Verify migration script names against package.json before deploy (2026-12-26)

- **Deployment docs drifted from the scripts:** `Progress.md` told operators to run
  `npm run migrate:tenants`, but that script was removed in an earlier change. Before listing or
  running migrations in a deploy checklist, confirm the script exists in `server/package.json`.
  The current existing-database backfills are `migrate:stock-conditions`,
  `migrate:carried-balances`, `migrate:normalize-emails`, `migrate:product-images`, and
  `migrate:member-store-scope`; prefer `--dry-run` first where supported.

## Client staff checks must mirror server membership rules (2026-12-25)

- **A role string alone is not enough to classify platform staff on the client.** The server
  treats an account as staff only with a staff role **and** zero `member` rows; the client
  originally used only `role === admin|super_admin`. A trader account with a leftover `admin`
  role therefore got redirected into `/admin` after login while every admin API returned 403.
  Use a shared `isStaffSession` predicate (role + empty `tenantId`) in all client guards, and
  keep the server's fresh DB check authoritative.

## Refuse ineligible admin login server-side before session creation (2026-12-25)

- **A client-side role check followed by logout is not access prevention.** When
  `/admin/login` accepted trader credentials through `/v1/auth/login`, the server issued a real
  session (and audit signin row) before the client noticed the role and signed out. Add a
  server-recognised portal marker or dedicated login path and reject ineligible accounts
  before Better Auth creates a session/pending 2FA cookie; keep the client check only as
  defense in depth, and verify no `Set-Cookie` or session row results in integration tests.

## Clean throwaway test databases after interrupted integration runs (2026-12-25)

- **Killing a `tsx --test` run before each file's `connectTestDb().close()` can leave
  `ownashop_test_*` collections behind; Atlas free clusters then fail new tests with "already
  using 500 collections". Run `cd server && npm run clean:test-dbs` after interrupted runs (it only
  touches that prefix). If Atlas DNS returns `querySrv ETIMEOUT` during connection setup, rerun the
  focused suite rather than treating it as an application failure.

## Seed unique/sparse-indexed fields with distinct non-null values (2026-12-25)

- **Integration test seeds for models with unique or sparse compound indexes (for example
  `Subscription.providerSubscriptionCode`, `Payment.reference`) must give each inserted document
  a distinct non-null value.** Two seeded rows with the field missing/null caused `E11000
  duplicate key` errors in the admin portal integration test. Read the model's index block and
  supply unique seeded values (or `$unset` where appropriate) before inserting test fixtures.

## Verify admin service contracts before asserting integration shapes (2026-12-25)

- **Admin list/detail contracts are stricter than they look:** business list `counts.members`
  counts active `member` rows only, business detail `team` comes from `member` rows (the owner is
  in `tenant.owner`, not necessarily a member row in seeded fixtures), list audit metadata omits
  undefined keys, and `WebhookEvent` is a named model export rather than a default export.
  Re-read the service/model before adding assertions; count expected audit rows by tracing every
  successful request instead of assuming one per action.

## Refresh memory against implemented code, not only the PRD (2026-12-25)

- **A project-state refresh must reconcile the PRD with current routes, models, services,
  client features, and `AGENTS.md`.** Historical guides can describe shipped work accurately
  and still lag after later slices, so no planning decision should rely on a stale document
  alone. Record durable decisions and reusable corrections in this memory directory, with a
  date, without copying secrets or environment values.

## Paystack subscription webhooks need status-agnostic code storage and matching fallbacks (2026-12-24)

- **Store `providerSubscriptionCode` whenever `subscription.create` arrives, regardless of the local status.** That event can reach us while the local row is still `trialing` or `expired`; filtering it to active-ish statuses silently dropped the code, so renewals could not be matched. Only active-ish rows should move their `currentPeriodEnd` from `next_payment_date`.
- **Match renewal payments by subscription code first, then fall back to stored `providerCustomerCode` (plus the plan id for `charge.success`).** Paystack `charge.success` renewals carry plan + customer code but no subscription code, and `invoice.update` can arrive before the code was stored; storing the code when matched lets later events find it. Never treat a charge with no plan and no subscription tag (trader invoice payments such as `INVPAY-...`) as a subscription renewal even if the customer code matches.
- **A 200 webhook delivery only means the event was acknowledged, not applied.** Return 200 to stop retries, but log a warning when a subscription-tagged charge matches no business so silent no-ops are visible; when reconciling, always re-check provider status and replay through the fixed handler rather than editing rows by hand.

## One test database connection per process (2026-12-22)

- **Keep integration files to a single `connectTestDb()` (one top-level test with subtests).** Better Auth's native client (`authDb` in `config/auth.ts`) is bound when the module is first imported, while Mongoose connects per call; repeated connect/disconnect cycles in one process can leave them pointing at different databases, so a test user verified through Mongoose looked unverified to Better Auth (403 "Verify your email address"). One connection for the whole file keeps both on the same database and matches the existing suites.
- **Never import anything that loads `config/keys` before `connectTestDb()` in a test file.** `env` reads `process.env` live, but services that capture values at import time (the Better Auth Mongo client) would capture the developer's `.env` database. Put pure-library tests in `misc-libs.test.ts`, which never touches a database.

## Local device queries need networkMode "always" (2026-12-21)

- **TanStack Query pauses queries while `navigator.onLine` is false by default.** A query that reads IndexedDB/localStorage (cached catalogue, offline outbox) never ran offline, so saved invoices did not appear even though storage held them; `staleTime: 0` and invalidation alone do not fix it. Set `networkMode: "always"` on local-only queries.
- **In dev Playwright tests, warm lazy route chunks before going offline.** Vite dev serves route modules on demand and has no service worker; navigating to the invoices list before opening the new-invoice form keeps its route loaded so offline save can navigate back.

## Verify an architecture claim in the code before rebuilding (2026-12-16)

- **Read the implementation behind a reported weakness before scoping a fix; if it is already handled, prove it with a test and correct the report.** A backend review called SSE notifications single-instance, but `notification-stream.ts` already fanned out through a MongoDB change stream, which is multi-instance safe; only an unused helper was local. Rebuilding it would have added a Redis pub/sub that was not needed. The fix became removing the dead helper and adding a cross-connection integration test.

## Uncommitted fixes are not on staging (2026-12-14)

- **Before live-testing against a deployed environment, confirm the code under test is actually deployed.** A smoke run hit the subscription-inactive wall because the gate fix existed only in the working tree while staging ran `main`. Check `git status` against the deployed commit (Render deploy history) first; if the fix is local, deploy it deliberately or expect the old behaviour.

## Ink tokens are not backgrounds (2026-12-13)

- **Never use a text token (`mainBlack`, `softGray`) as a background.** In dark mode those tokens invert, so `bg-mainBlack text-white` became white-on-white in the product preview card. Backgrounds must use surface or panel tokens (`bg-card`, `bg-ink-950`, `bg-brand-forest`, `bg-surface-*`) that keep their role in both themes.

## Clearing query cache during logout (2026-12-12)

- **Do not clear the query cache while authenticated children are still mounted.** `queryClient.clear()` in the logout handler removed the session query before the redirect committed, so the dashboard re-rendered with `session === undefined` and crashed on `session.name`. Gate route children on the context they require (`{session ? <Outlet context={{ session }} /> : null}`) and guard property access defensively; clearing after navigation is not a guarantee because observer notifications are synchronous.

## Vite public assets (2026-12-10)

- **Never import files from `public/` in client code.** Vite serves `public/`
  at the site root and rejects module imports of those files ("Assets in the
  public directory cannot be imported from JavaScript"). Either reference the
  root URL as a string (`const logo = "/whitelogo.png"`) or move the file into
  `src/assets/` and import it from there. This broke
  `client/src/routes/auth/layout.tsx`; the fix was replacing the three
  `../../../public/*.png` imports with URL constants.

## Filters and strict schemas (2026-12-10)

- **Strip UI sentinels before they reach the API.** Sending `profile=all` to a
  strict enum (`retail`/`semiWholesale`/`bulkImporter`) produces a 400 that
  looks like a server error. Map "all" to `undefined` at the call site (or in
  the path builder) and keep the server schema strict.

## Customer flow (2026-12-09)

- **Money math belongs on the server.** The client preview is advisory; the
  server recomputes subtotal, discount, carried balance, and total from line
  prices and never trusts a posted total.
- **A public link is authentication.** Derive the token deterministically
  (HMAC with a version), store only its hash, and make rotation bump the
  version so a leaked link dies.
- **Settling a bill that carries old debt needs an allocation rule.** Apply
  money to the oldest open invoice first and keep any surplus as credit, or
  the same naira gets counted against two bills.

## UI composition (2026-12-09)

- **Prefer the shadcn/Base UI primitives over raw elements.** Style forms with
  `Label`, `Input`, `Textarea`, `Select` (`SelectTrigger`/`SelectContent`/
  `SelectItem`) and the `Field*` helpers from `src/components/ui/` instead of
  hand-rolled `<label>`/`<select>` plus class strings. The primitives already
  carry focus rings, invalid/disabled states, and dark-mode variants; add only
  the layout/size classes (for example `h-11 w-full rounded-xl`). Use
  `Controller` to wire Base UI `Select` into react-hook-form.

## Stock transfers (2026-12-09)

- **Array filters are not a guard.** Mongoose can drop operator conditions from
  `arrayFilters` (a `$gte` quantity guard was silently ignored), and automatic
  `updatedAt` timestamps make `modifiedCount` nonzero even when the `$inc`
  matched no element. Put the guard in the document query (`$elemMatch`), pass
  `timestamps: false` for balance updates, and only trust `modifiedCount` when
  the query itself proves a matching element exists.
- **A no-op update still returns the document.** `findOneAndUpdate` with a
  non-matching array filter returns the unchanged doc, so `if (!updated)` never
  fires. Use the `updateOne` result counts for stock/balance math.
- **Legacy rows miss equality filters.** Old stock rows had no `condition`
  field, so `condition: "new"` filters matched nothing and transfers silently
  moved no stock. Backfill the field with a migration (`migrate:stock-conditions`)
  and also heal missing values at the point of use.
- **Suspect stale code before suspecting subtle logic.** The dev server had not
  reloaded the edited TypeScript file; three "impossible" results were just old
  code. Check that the running process restarted (PID/log) before deep debugging.

## Location flow review (2026-12-09)

- **A positional badge is not a setting.** "Main" was `index === 0` over a
  creation-date sort, so it could never change and nothing else used it. If a
  UI attribute implies user intent, persist it and give it one owner.
- **A first-page query quietly undercounts aggregates.** The location detail
  page used `limit: 100` for stock value/units/low-stock; use the paginating
  helper (`getAllProductsForStore`) whenever a number is summed across all rows.
- **A default must survive deletion.** When removing the row that holds a
  default flag, promote another row in the same operation path.

## Auth and privacy follow-up (2026-12-09)

- **Registration must not create a session if the response is generic.** A
  `Set-Cookie` on new accounts but not existing ones is an enumeration oracle.
  Verify the email first, then create the session in the verification handler.
- **Revoke sessions in the store, not only in memory.** `req.session.destroy()`
  clears the current cookie; `sessions.deleteMany({"session.userId": id})`
  clears every device after a password reset or account deletion.
- **A shared rate-limit store can be MongoDB.** With an atomic pipeline upsert
  and a TTL index on `resetAt`, no Redis/Memcached dependency is needed.
- **Account deletion is a product decision, not just a delete query.** Owners
  with active members are blocked; unverified accounts expire after 30 days;
  image cleanup is delegated to the existing orphan sweep.
- **Middleware is constructed at import time, before `connectToDB()`.** A custom
  rate-limit store that creates an index in `init()` must wait for the Mongo
  `connected` event (or create it lazily on first use), or the index silently
  never exists.
- **Send conflict mail only to the address already on file.** On a phone-only
  registration conflict, emailing the newly submitted address reveals that the
  phone is registered. Notify the existing account's email instead.
- **Removing a "still valid" response needs a silent cooldown.** Making resend
  generic also removed the old no-resend window; add a per-account cooldown that
  still returns the generic success, or the endpoint becomes an email bomb.
- **Every stored PII category needs an expiry.** Successful emails were deleted,
  but failed ones kept recipient addresses and bodies forever; include them in
  the retention sweep.
- **A data export is a read of everything, so scope it like the source routes.**
  Guarding the route with `verifySession` is not enough: a removed member can
  still hold a session, and staff can read a tenant-wide export. Check
  `membershipStatus` and `tenantRole` inside the service and return only what
  that role may see in the UI/API.
- **Retention must cover every terminal status, plus stuck in-flight rows.**
  Deleting only `pending` invites missed `expired`/`revoked`, and deleting only
  `failed` emails missed rows a crashed worker left in `sending`. Sweep all
  non-accepted invite statuses and reclaim stale `sending` claims.
- **`allowScripts` is advisory, not a sandbox.** npm 10 (Node 22 in CI) ignores
  it entirely. Enforce the allow-list with `npm ci --ignore-scripts` and an
  explicit `npm rebuild <allowed packages>`; keep the field only as
  documentation.

## Security hardening (2026-12-09)

- **Express proxy setting has a space: `app.set("trust proxy", 1)`.** The hyphenated
  `"trust-proxy"` silently sets an unrelated custom setting, so `req.ip` becomes the
  proxy address and per-IP rate limits collapse behind a reverse proxy. Trust one hop,
  not `true`, so clients cannot spoof `X-Forwarded-For`.
- **A `.env` file is not protected until it is in `.gitignore`.** The root ignore file
  only had `.env.mcp`; add `**/.env*` with `!.env.example` before the first commit.
- **Log serializers must sanitize query strings and error configs.** Reset/invite
  tokens travel in `?token=`, and Axios errors can carry the Paystack `Authorization`
  header. Mask those values; do not rely on `NODE_ENV` alone.
- **Authenticate before large body parsers.** A route-level `express.json({limit:"40mb"})`
  mounted before auth lets anonymous callers force 40 MB parsing. Run session/tenant
  checks first, then parse.
- **Prefer `crypto.randomInt` for OTPs and `timingSafeEqual` for secrets.** `Math.random`
  is not a security boundary, and `!==` on a secret is timing-sensitive.

## Multi-tenant work (2026-11-23)

- **Run the backfill before relying on new required fields.** `User.tenantId` was already
  `required` but never written on registration, so registration could not succeed. A migration
  plus the registration rewrite had to land together. Always check schema defaults/required
  fields against every `create()` call when changing models.
- **Drop legacy indexes before adding new unique indexes.** `subscriptions.user_1` and the
  partial `subscriptionpayments.user_1` would have rejected tenant-scoped inserts. Index changes
  that move ownership need an explicit migration step, not just a schema edit.
- **Do not trust session roles for tenant authorization.** `requireTenant` re-reads
  `tenantRole` and `membershipStatus` from MongoDB on every scoped request. Keep that pattern
  for any future permission field that can change during a session.
- **Keep invite acceptance atomic.** Claim the invite by unique id + `status: "pending"`, make
  the membership change, and release the claim on failure. This prevents double-use and leaves
  no accepted-but-unjoined invite on errors.
- **Prefer explicit over defaulted privilege.** `tenantRole` must be set by the caller; giving
  it a default of `"owner"` would silently promote any user created without it.
- **Check the client auth middleware when adding public flows.** `guestMiddleware` had to allow
  `redirectTo` so an invited user already signed in as another account can reach login.
- **Verify docs match code after behavior changes.** `Guide.md` and `Progress.md` documented the
  old per-user subscription model and `admin` default; they were updated in the same pass.
- **Lint can be made clean with minimal impact.** The pre-existing `react-refresh` error came
  from exporting `badgeVariants`, which no other file imported. Removing that unused export
  fixed lint without moving files or changing behavior.
- **Keep `buttonVariants` out of `button.tsx`.** Exporting it from the component file reintroduces
  the `react-refresh/only-export-components` lint error. `button-variants.ts` is the single source;
  re-check that export if lint suddenly fails after unrelated edits.
- **Never read `event.currentTarget.value` inside a state updater.** React clears `currentTarget`
  after the handler returns, but functional updaters can run later during render, causing
  "Cannot read properties of null (reading 'value')". Capture the value in a local const first,
  then use that const inside `setState((current) => ...)`.
- **Keep Mongoose options current.** With Mongoose 9, `findOneAndUpdate(..., { new: true })` logs
  a deprecation warning; use `{ returnDocument: "after" }` instead. Check every call site after
  a dependency major upgrade — `emailcron.ts` already used the new form, but the subscription
  and invite services still had five old ones.
- **Don't lose a trial when an upgrade checkout is abandoned.** Starting Paystack checkout used
  to overwrite `trialing` with `pending`. Preserve the trial status until a payment is actually
  confirmed, and restore it when verification reports a failed/abandoned payment.
- **React's stricter hooks lint rules are useful, not noise.** Avoid `setState` synchronously in
  an effect and avoid reading refs or `Date.now()` during render. Derive values from query data
  and keep timers in query callbacks instead. The onboarding store-ID hydration and payment
  poll timeout were both rewritten this way and got simpler.
- **Seeded UI state must survive re-entry.** `sessionStorage` alone broke step 4 after a failed
  payment and from the dashboard's "Manage plan" link. A small tenant store-list endpoint made
  re-entry deterministic without trusting client-only state.
- **Do not trust saved progress without its prerequisites.** Onboarding derives a reachable step
  from the saved step plus the draft/store data instead of setting state from an effect. A stale
  `step=4` with no store now resolves to step 1, and the URL remains the source of truth.
- **Refs are not render state.** The React lint rules rejected reading a ref during render;
  `useState(() => readOnboardingProgress())` expresses "read once on mount" without hiding state
  in a ref.
- **Preserve query parameters through auth redirects.** `redirectTo` previously kept only the
  pathname, so a Paystack callback reference was lost if the session expired. Use
  `pathname + search` and validate the result before navigating.
- **Verify on the first status check, not on a timer.** Waiting three minutes for a webhook made
  successful callbacks look pending. An atomic, throttled verification claim on the payment
  record makes the callback path self-sufficient and keeps webhook double-processing harmless.
- **Check unused imports when touching route files.** `upload.routes.ts` already imported
  `requireRole` but never used it; the real fix was adding session/verified-email/tenant
  middleware, not importing more helpers.
- **Keep auth links aligned with client routes.** Reset emails pointed at a nonexistent
  `/auth/reset-password` page and the reset screen jumped to `/admin/login`. Both were corrected
  together so the whole recovery path works.
- **Lazy expiry plus a cron sweep covers both read and write patterns.** Marking stale
  subscriptions expired on `GET /subscriptions/current` keeps the UI honest immediately, while a
  protected `/cron-subscriptions` endpoint handles records nobody reads.

## Uploads (2026-12-05)

- **Cloudinary errors are plain objects, not always `Error` instances.** The SDK rejected with
  `{ message: "cloud_name is disabled", name: "Error", http_code: 401 }`; an extractor that only
  accepted `Error.message` or nested `error.message` turned that into "Unknown error". Handle
  top-level `message`, nested `error.message`, `error` strings, and `http_code`, and log the raw
  error once so the next failure is diagnosable.
- **Validate optional credentials at the point of use.** Empty `CLOUDINARY_*` values passed
  startup validation but produced a generic 502. A `isCloudinaryConfigured()` guard now returns
  503 with an actionable message from `/v1/upload`. Keep this pattern for other optional
  provider credentials.
- **Never print secret values while debugging.** Check env keys for presence/length only; define
  an explicit setup message for missing configuration instead of echoing raw env contents.
- **The upload response's `secure_url` is not an optimized delivery URL.** It has no
  `f_auto/q_auto` or width transformations, and responsive-breakpoint URLs come back in a
  separate array. Build delivery URLs from `public_id` with `cloudinary.url()` and store the
  base, `srcSet`, and thumbnail variants instead of relying on `secure_url`.

## Product variants (2026-12-08)

- **Hidden fields are still validated.** The product form's resolver always required the flat
  `retailPrice`, but that input is unmounted when variants are enabled, so `handleSubmit` failed
  silently before the variant branch ran. When a field is conditionally hidden, make its schema
  requirement conditional too (or validate it in the branch that actually uses it).
- **Client mirror schemas drift from the server contract.** The client's `variantRequestSchema`
  stock rows rejected `condition` while the server accepted `new | damaged`, so damaged stock
  failed client validation first. When adding a field to a server payload schema, update the
  client's strict-object mirror in the same change.

## Verifying races against shared Atlas — 2026-12-12

- Atlas users can't `dropDatabase`, so a scratch database is not available. Write the guard test
  into the app database under throwaway ObjectIds and delete by `tenantId` in a `finally` block.
- Shell history: don't reach for Python for text edits on this machine (not installed). Use the
  edit tool with `replaceAll`.

## Store fields live in three places, not two — 2026-12-12

- Adding `leadTimeDays` to the update schema was not enough: create routes use `strictObject`, and
  the locations page sends the parsed form (including the new field) to `POST /v1/stores`, which
  would have rejected it as an unknown key. Any new store field must be added to BOTH
  `createStoreSchema` and `updateStoreSchema`, plus the list select, the `Store`/`StoreSummary`
  client types, and `UpdateStoreRequest`.

## Backdating timestamps needs the native driver, not Mongoose updateOne

- `Model.updateOne({ $set: { createdAt } })` is silently overridden when the schema uses
  `timestamps: true`, so a verification script can "backdate" data that is still dated now and
  produce a misleading pass. Use `Model.collection.updateOne` for test fixtures.
- Screenshots from the Playwright MCP come out blank in this environment. Use
  `browser_snapshot` (the accessibility tree) to verify UI, and never claim a screenshot showed
  something it didn't.
- `react-refresh/only-export-components` fails when a component file also exports a plain
  helper. Put shared helpers in `lib/` (for example `lib/run-out.ts`) and run lint after every
  UI edit.

## `FormBox` carries 12px of trailing space from its legend

- `FormBox` wraps the whole field in `FieldLegend`, which has `mb-3`. In a stacked
  form that is invisible padding; in a row with `items-end` it misaligns the
  neighbouring button by 12px. Scope it away with `sm:[&_legend]:mb-0` on the
  FormBox (as the team invite form does) rather than changing shared spacing.
- With `items-end`, an error message under one field re-aligns every column in
  the row. For inline `FormBox` rows, use `items-start` and pin the button to the
  input line with a hidden label-height spacer (`flex flex-col gap-3` + hidden
  `text-sm leading-snug` span), so errors only grow their own column.

## Check every declaration file before saying an API doesn't exist

- I grepped `react-router/dist/development/index.d.ts` for `prefetch`, found nothing, and told the
  owner it wasn't supported. It is: the `Link`/`NavLink` prop lives in `lib/dom/lib.d.ts`, and the
  sidebar already used `prefetch="intent"`. Search the whole package (or the docs) before
  concluding an API is missing, especially in a major version newer than training data.

## Better Auth Mongo reference fields are ObjectIds

- Its adapter converts any field that references another model's `id` to an ObjectId on write and
  back to a string on read. A migration that writes strings makes its `$lookup` joins silently
  return nothing (login failed with "Invalid email or password" while bcrypt verified fine).
- `createOrganization({ userId })` also writes raw ObjectIds for member references, while other
  paths differ. Prefer one write path, and make Mongoose models on Better Auth collections declare
  reference fields as `Schema.Types.ObjectId` so query filters cast correctly.
- Cookies from `auth.api.*` calls only reach the browser if you forward them: use
  `asResponse: true` and copy `headers.getSetCookie()` onto the Express response.
- Scripts that import the auth config keep a MongoClient open; end them with `process.exit(0)`
  or the shell waits forever.

## Vite proxy prefixes match in order

- `/api` with `rewrite: path => path.replace(/^\/api/, "")` turns `/api/auth/...` into
  `/auth/...`, which misses a handler mounted at `/api/auth`. Add a more specific
  `/api/auth` proxy entry before it and make the generic rewrite skip that prefix.

## EventSource drops events without data

- `event: notifications\n\n` looks valid over curl but the browser never dispatches it: the SSE
  spec discards an event whose data buffer is empty. Always write
  `event: notifications\ndata: {}\n\n`.

## Hand-written writes into Better Auth collections must match its BSON types

- Better Auth's Mongo adapter stores reference fields as ObjectIds (and reads them back as
  strings). A direct `insertOne` with string ids looks fine in the database but breaks every
  `$lookup`/member query. Use ObjectIds for `userId`/`organizationId` in anything you write
  yourself, and cast on read.

## Git Bash /tmp is not Node's /tmp on Windows

- Node resolves `/tmp/...` as `C:\tmp\...`, while Git Bash maps `/tmp` elsewhere. Pass file
  contents as arguments, or use an explicit Windows path, when shell and Node share a file.

## A scrolling flex child needs a bounded parent and min-h-0

- `min-h-svh` lets the sidebar grow past the viewport, so `flex-1 overflow-y-auto` never
  activates and the pinned footer card is pushed off-screen. Use a fixed height (`h-svh`),
  `overflow-hidden` on the parent, and `min-h-0` on the scrolling child.

## Never call process.exit(0) in a finally block of a verification script

- A script that used `finally { ...; process.exit(0) }` reported success and printed nothing even
  though the try block threw; the forced exit swallowed the error and truncated stdout. Let the
  error propagate, and exit after the cleanup only on the success path.
- Also: when a script creates a document and then looks it up, pass the same `_id` to `create`;
  Mongoose otherwise generates its own.

## A form with two save paths needs the payload audited twice

- The variant branch of the product form built its own request object, so fields added to the
  non-variant path (cost price) were silently dropped for variant products, and a separate strict
  client schema rejected the new variant field before submission. When adding a field to a form,
  grep for every place the request body is assembled and every strict schema it passes through.

## Aggregation bucket labels must match the TypeScript keys

- `$switch` returned `days31to60` while the JS object used `days31to60Kobo`, so `entry[bucket] += amount`
  created a `NaN` field and the real bucket stayed 0. Keep the Mongo labels identical to the typed
  keys, and check a non-zero fixture, not just an empty one (zeros hide the bug).

## Subscription gates must exempt pre-plan onboarding writes

- `requireActiveSubscription` guarded store and product creation, but a brand-new tenant has
  status `none` until the plan step at the end of onboarding, so setup was blocked before the
  user could ever subscribe. When gating writes, check the whole journey: allow initial setup
  while `status === "none"` and the user is not onboarded yet, and keep the gate for expired
  subscriptions. `req.user.isOnboarded` must also actually be populated by `verifySession` -
  declaring it in the Express type is not enough.

## Raw driver queries need explicit id casting (2026-12-15)

`authDb` is the raw MongoDB driver, so a filter `{ userId: "6b21..." }` silently
matches nothing when the stored value is `ObjectId("6b21...")`. Better Auth's
adapter stores `userId` and `organizationId` as ObjectIds. This made account
deletion impossible (401 "Password is incorrect" for every user) and could leave
auth rows behind after a deleteMany that matched zero documents.

Rule: in any `authDb.collection(...)` filter, use `idVariants(id)` from
`server/src/libs/object-id.ts`, never a bare string. Mongoose models cast, the
raw driver does not. And verify deletion on staging with a real account before
claiming it works - the typechecker cannot see an empty match.

## Integration tests silently leaked a database per run (2026-12-16)

The dev Atlas cluster hit `cannot create a new collection -- already using 500
collections of 500`, which failed the account-deletion test for reasons that had
nothing to do with the code under test. Cause: `server/src/tests/test-db.ts`
cleaned up with `mongoose.connection.dropDatabase().catch(() => undefined)`, and
an Atlas application user is **not** allowed to run `dropDatabase`. The rejection
was swallowed, so every run left ~20 collections behind until the cluster was
full - 20 leaked `ownashop_test_*` databases, 276 collections.

Fix: drop each collection (`listCollections` + `dropCollection`), which the same
user *can* do; the database disappears once the last collection goes. Rule of
thumb: a cleanup that catches and discards its own error must be proven on the
real target, not just locally where permissions differ. Check
`listDatabases` after a run before trusting a "skipped" integration test.

**Update (2026-12-23):** the cleanup still leaks whenever a test file fails before
its own `db.close()` (a failed assertion skips it), so the cluster can fill again.
Recovery is `npm run clean:test-dbs` (drops only `ownashop_test_*` databases) -
run it before a suite if integration tests start failing with Atlas error 8000
"cannot create a new collection".

## GitHub Actions service `options` are docker flags (2026-12-16)

`services.mongo.options: --replSet rs0` failed with `unknown flag: --replSet`:
the runner passes options to `docker create`, not to the container's process. To
give mongod an argument, start it in a step instead:
`docker run -d --name mongo -p 27017:27017 mongo:7 --replSet rs0`.

Also: Better Auth wraps sign-up and session creation in a transaction, which a
standalone mongod refuses. Any test that drives `auth.api.*` needs a replica set
(CI now starts one; production is Atlas, which is one). Existing integration
tests never hit this because they only touched models and the raw driver.

And when a CI job fails before checkout, no later step runs - so a
failure-comment step posts nothing. Job logs are readable through the GitHub
API with the repo's stored git credential, which beats guessing.

## Do not redeclare an index a library already owns (2026-12-16)

Mongoose's read-only view of Better Auth's `user` collection declared
`email: { unique: true }`, so Mongoose built a background index `email_1` while
Better Auth's adapter built `user_email_uidx` on the same key. Two symptoms:
an intermittent `LockTimeout` in the sign-up transaction (index build vs.
transaction on the same collection) and, once surfaced, `Index already exists
with a different name`. Rule: when a library owns a collection, mirror only the
fields you read - never its constraints. Same key pattern with a different name
is an error in MongoDB.

## Switch to main before starting the next slice (2026-12-16)

Twice in one session, edits for the next PR were made while still on the
previous (already merged) branch, so `git checkout main` failed with "local
changes would be overwritten" and every step after that in the same command was
skipped silently (the commit and push never ran, and the log printed the old
commit). After merging a PR: `git checkout main && git pull` FIRST, then edit.

## `.partial()` does not remove `.default()` (2026-12-16)

An update schema derived from a create schema with `createXSchema.partial()` still
applies each field's `.default()` to omitted keys (verified on Zod 4:
`createCustomerSchema.partial().parse({})` returns `{ priceProfile: "retail" }`).
The service then writes that default over the stored value, so a PATCH that never
mentioned `priceProfile` silently reset it. Rule: for every defaulted field, the
update schema must override it with a plain `.optional()` (or build the update
schema separately), and a test should assert that omitted fields are unchanged.

## Compare Mongoose ObjectIds as strings (2026-12-16)

`membership.organizationId === invite.organizationId` is always false: the two are
separate `ObjectId` instances even when they hold the same 24-hex id. Invite
acceptance therefore never noticed an existing member and fell through to the
signup/join path. Rule: `.toString()` (or `ObjectId.equals`) both sides. The bug
hid for months because every test used a fresh user with no membership.

## Seeding QA tenants on the running dev server (2026-12-17)

- Adding or editing a file under `server/src/scripts/` makes nodemon restart the API; wait for
  `GET /health` before calling it. Run the script from `server/` so dotenv loads `server/.env`.
- Registration deliberately returns a generic 201 for an existing email OR phone and creates
  nothing. A fixed QA phone number silently blocks every repeat seed; derive a unique phone per run
  and clean up QA users by email prefix afterwards.
- Mark seeded users `emailVerified` and `isOnboarded` in the `user` collection and seed a
  `subscriptions` row with a non-null unique `providerSubscriptionCode`; null hits the stale
  sparse-unique index and throws E11000.
- For environment-affecting QA, verify overflow at 390/320 with
  `document.documentElement.scrollWidth <= clientWidth`, and dismiss the cookie banner before
  full-page screenshots so fixed overlays don't cover content.

## Dark-mode contrast and QA seeding round 2 (2026-12-17)

- A solid status color is not a background for white text in both themes: check
  `text`/`bg` contrast per theme. `bg-status-out text-white` is fine in light but fails in dark;
  add `dark:text-lime-ink`. Same for icon chips like `bg-warm-ink text-white`.
- List API envelopes differ per route (`/stores` -> `body` array, `/products` -> `body.items`,
  `/customers` -> `body.items`). Read the controller before writing a seed script instead of
  assuming one shape.
- To sign in a seeded QA user, the email OTP lives in the `verification` collection as
  `identifier: email-verification-otp-<email>`, `value: "<otp>:<attempts>"`; POST it to
  `/v1/auth/verify-account?email=...` and keep the `ownashop.session_token` cookie.
- When verifying cookies in Playwright, never `decodeURIComponent` the session value: the server
  sends it percent-encoded and the browser echoes it verbatim; decoding breaks the signature.
- The dashboard redirects to `/onboarding` while `user.isOnboarded` is false. For QA screenshots,
  set that flag in the `user` collection first.
- The `tenants` collection is keyed by `_id` (the organization id), not `tenantId`. Tenant cleanup
  must delete it by `_id`; tenant-scoped collections like `stores`/`products` use `tenantId`.
- A fixed QA phone number can silently block account creation because registration treats
  email OR phone as existing; derive a unique phone from the timestamp in seed scripts.
- The e2e API and the Vite client share the `localhost` cookie jar across ports; to test an
  anonymous page, open a fresh Playwright context instead of reusing the signed-in page.
- Invoice creation has no offline queue: \`offline-payments.ts\` only queues payment
  recording on an existing invoice and replays it from the dashboard layout. E2E invoice
  creation therefore goes through the form; the offline replay is a separate payment spec.
- Base UI selects are e2e-friendly as \`getByRole("combobox", { name: <label> })\` then
  \`getByRole("option", { name: <substring> })\`; the label association comes from FormBox's id.
- Fixed overlays break Playwright clicks: the cookie banner intercepts buttons near the bottom
  of the page. Dismiss it in the test before interacting (`dismissConsent` helper).
- Do not assert "pending banner disappeared" after an offline replay: a failed sync is kept with
  "Could not send" and the item stays. Poll the localStorage queue length instead, then assert
  the payment row count on the invoice.
- `formatKobo` drops the decimals for whole naira (`₦5,000`, not `₦5,000.00`); match the
  rendered text accordingly.
- Backticks inside a double-quoted `node -e "..."` shell argument are command substitutions; use
  a single-quoted heredoc for scripts that contain markdown code spans.
- A "data fails to load" report after adding a query param is often a stale dev API: this nodemon
  did not restart on file changes, so the old strict Zod schema rejected the new param with 400.
  Check the running process uptime (`/health`) before debugging the new code.
- Integration tests that assert dedupe-key uniqueness must `await Model.init()` before inserting: Mongoose builds indexes asynchronously, so on a fresh CI database two inserts can slip past a unique index that has not finished building (seen in `notification-cron.integration.test.ts`).
- The partial unique index on `Store` (`{ tenantId: 1 }` where `isDefault: true`) means test fixtures creating two stores for one tenant must set `isDefault: false` on the second; `service-coverage.integration.test.ts`'s `baseStore` previously set it on both and failed whenever the index finished building before the fixture ran. The notification dedupe subtest in the same file also needed `await notificationModel.init()` before inserting, since its duplicate slipped through when the index was still building in CI.
- A public bearer-link page (statement, bill) needs a revocation path, not just a version field: add the owner/manager rotate endpoint + UI affordance in the same change so leaked links can actually be killed. Keep customer-facing primary actions on mobile at 44px with AA contrast (pill link, not 12px text) and unique `aria-label`s per row.
- `api.post<T>` in the client returns the full `ApiSuccessResponse<T>`, so mutation `onSuccess` data is `{ success, message, body }`, not the body directly; read `response.body.<field>`.
- `startTenantTrial` returns 409 until the tenant has a store; integration tests that need an active subscription must create the store first, then POST `/v1/subscriptions/trial`.
- Any invoice total aggregate that means "money billed" must subtract `carriedBalanceKobo`
  (`totalKobo - carriedBalanceKobo`), because the carried previous balance was already billed on
  the older bill; profit/revenue reports over line items do not need this. When adding a new
  status, grep every `status === "sent" || "partial"` / `status !== "void"` and client status
  chip switch so carried bills are not shown as owing, offered for payment, or given actions the
  server rejects (e.g. void).
- Before adding a migration script, check `README.md`/`Guide.md` script tables and `package.json`
  `migrate:*` entries; keep reconciliation reads and math inside the same transaction as writes so
  a retry cannot compute totals from stale outer reads. Legacy repair scripts must explicitly skip
  `void`/`draft` rows (never feed them to `nextInvoiceStatus`), and when a total shrinks, move any
  resulting overpayment to customer credit and cascade the shrink to newer bills referencing the
  row instead of leaving them overcharging. When moving overpaid invoice money to customer credit,
  also shrink the succeeded payments' `allocations` to that invoice; otherwise a later refund
  reverses the old allocation and leaves the credit behind. Shrink only the not-yet-reversed
  portion of each allocation (`refundedKobo`/prior reversal plan), and include legacy payments
  with empty allocations by materializing their fallback allocation first. In reversal code,
  never let a clamp silently drop money: route any excess beyond the invoice's current paid
  amount to customer credit (like `unallocatedKobo`). Dry-run migrations that process multiple
  candidates need a shared in-memory overlay (or a rolled-back transaction) so later candidates
  see earlier projected mutations; per-candidate dry runs can diverge from the real run.
- In service mutations that touch money and stock, re-read and re-validate the document inside
  `runInTransaction` and put `applyStockMoves` inside the same transaction (with the session);
  validating before the transaction lets a concurrent carry/payment slip through and restoring
  stock before the transaction leaks stock if the transaction aborts.

## Do not assume the local `.env` database is what the deployed API reads (2026-12-26)

`server/.env` points at `ojahub`, which held `super-test@example.com` and test tenants, but
the deployed Render API wrote to the empty `ownashop-prod` database. A production login
returned a generic `401` while Better Auth logged `User not found`, and the `signin_failed`
audit row landed in `ownashop-prod`. Before planning live admin smoke or calling migration
checks "production", confirm which database the deployed service actually uses (logs,
audit rows, or config) and never label local DB evidence as production. No tenant/business
state was changed by the failed probes.

## CodeQL on new admin code (2026-12-28)

- Do not use `/^[^\s@]+@[^\s@]+\.[^\s@]+$/` on user input: CodeQL flags it as a polynomial regex. Validate emails with a linear character scan.
- Do not assign a request query field straight into a Mongo filter object (e.g. `{ role: query.role }`): CodeQL flags NoSQL injection. Narrow values to literal strings at runtime and wrap the value in `$eq` (or put it inside an escaped regex) before passing the filter to Mongoose.
- CodeQL default setup only runs on PRs into the default branch (`main`); a promotion PR can surface alerts for code that already merged into `staging`. Fix on a branch into `staging`, then let the promotion PR re-run CodeQL before merging.

## Production bootstrap without leaking secrets (2026-12-28)

- To run `admin:grant` against production without printing credentials, read `MONGO_URI`/`DB_NAME` from Render's API inside the shell command substitution, pass them as process env for that single command, and redirect stdout to a local temp file outside the repo. Never echo the file; inspect only sanitized lines or line counts.
- For live production smoke, store the one-time password and TOTP URI only in temp JSON outside the repo, generate TOTP codes in the smoke script, and print only status/check summaries. After the smoke, tell the owner to rotate the password and move the TOTP secret into an owner-controlled authenticator; once confirmed, delete the temp credential/state files and record completion.
- Playwright production smoke can use `E2E_BASE_URL=https://ownashop.vercel.app npx playwright test e2e/<temp>.spec.ts --reporter=line`; delete the temp spec afterward so no credential-reading test is committed.

## Mongoose defaults do not backfill existing documents (2026-12-31)

- A schema `default` only applies to new documents. Queries on a newly added field must tolerate missing values (`{ $ne: 1 }`/normalize with `?? 0`), not filter on the default value (`verificationTier: 0`), or every pre-existing tenant silently misses the new behavior. Add an integration test that `$unset`s the new fields to simulate legacy rows.
- Privacy and docs must describe the flow the code actually performs (KYC sends only the ID number to Prembly and compares name/DOB locally), and helper hints must not promise visibility the server never delivers.

## Better Auth plugin routes bypass app gates (2027-01-01)

- Better Auth's email-OTP plugin creates a verified account and session through `POST /api/auth/sign-in/email-otp` unless `disableSignUp: true` is set. Ownashop only uses email OTP to verify existing registrations, so keep it disabled and block the HTTP OTP sign-in/send routes while the beta gate is active.
- The organization plugin mounts `/api/auth/organization/*` endpoints automatically, and accepting an invitation there bypasses Ownashop's beta consent, store scoping, and audit flow. Block that prefix before Better Auth always, set `allowUserToCreateOrganization: false`, and add throwing create/invite/accept hooks as defense in depth.
- When a shared helper has a test-only catalog override (e.g. `setBetaAgreementCatalogForTests`), every resolver entry point (`resolveBetaAgreement` and `betaAgreementEnabled`) must default to the active catalog, not the frozen production export, or active-gate HTTP tests fail with a startup-style unknown-version error.
- In client queries, a cached `{ enabled: false }` is not proof the gate is off: refetch on mount and treat cached-disabled while fetching, or any error, as unknown so Google stays hidden and submission stays blocked until fresh status arrives.
- Never store beta agreement acceptance as a boolean in form state: a background refetch can switch the active version from v1 to v2, leaving the checkbox checked and sending acceptance for text the user never saw. Store `acceptedVersion`, derive acceptance from exact equality with the active status, and clear/update it only from the checkbox using the version currently displayed.
- Integration tests must blank gate/provider env keys (`BETA_AGREEMENT_VERSION`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`) to `""` in `connectTestDb` before `config/keys` imports. Deleting them lets dotenv reload a developer's `.env`, which can fail startup validation or flip gate-off assertions; empty values are preserved by dotenv.

# Beta-readiness build packet

**Work branch:** `feat/beta-readiness` from `origin/staging` at `1054b4e` (PR #147 KYC already merged). Rebase before implementation if `origin/staging` moves. The existing uncommitted `AGENTS.md` change must stay untouched and out of the PR.

**Owner decisions locked for this task**

- Offline beta scope is final: cached catalogue (customers, locations, products) plus the offline invoice and cash/manual payment outbox. Do **not** add server invoice list/detail caching or TanStack Query persistence.
- OpenCode's inference API is the AI sub-processor: DeepSeek for order extraction, Whisper for voice transcription.
- Beta agreement acceptance must be versioned and recorded against the user and invitation. It stays disabled until the owner supplies counsel-approved final wording and approves publication.
- Staging smoke may use temporary test trader/data and real Paystack **test-mode** checkout/webhook only. No production changes.

## Goal

Make the beta launch safe to operate and truthful to users without publishing unfinished legal terms:

1. Disclose the optional AI order-capture sub-processor and the exact offline device-storage scope in `/privacy` and `PRIVACY.md`.
2. Build production-ready, default-off, versioned beta-agreement acceptance for registration and invitation joining, with server-side evidence.
3. Keep accepted agreement text out of the public product until counsel approves it; serve only an immutable, approved server-side catalog entry when activated.
4. Correct stale status docs (monitoring is done; offline scope is decided) and define/run a safe staging smoke against test-mode Paystack.
5. Leave all behaviour unchanged while the beta gate is unset.

## Non-goals

- Authoring or paraphrasing the final beta agreement; replacing `[OWNER]`/`[LEGAL]` markers in `tasks/beta-agreement.md`; providing legal advice.
- Publishing any placeholder, draft, lorem-ipsum, or test agreement through the public API/page.
- Adding offline storage for server invoice lists/details, query persistence, or offline card checkout.
- Enabling a live AI provider or changing AI extraction behaviour.
- Retroactively forcing existing users/sessions to accept a new agreement version, or building a login-time re-consent flow when a version changes.
- Building a post-OAuth acceptance interstitial. While the gate is active, Google sign-in is disabled at the server config level (see decision below).
- Running production Paystack flows, changing production env/DB, or exercising a real dispute. Item 6 of `tasks/beta-readiness.md` remains separately open.
- Fixing unrelated privacy drift (for example, syncing unrelated activity-log wording between `PRIVACY.md` and `/privacy`).

## User-facing outcome

- The Privacy Policy pages explain that AI order capture is optional and only works when the deployment configures AI and the business owner turns it on; when used, pasted text, photos, or voice notes go to OpenCode's inference API, with DeepSeek extracting orders and Whisper transcribing voice, and Ownashop does not store order photos server-side.
- Users can clearly see that offline mode keeps only the saved catalogue, locally created invoices waiting to sync, and queued cash/manual payments — not their server invoice list or invoice details.
- While the beta gate is active, new email/password registrants and people accepting an invitation see an explicit required checkbox linking to the approved Beta Agreement. They cannot register or join without accepting the current version; the flow records the version and server timestamp. Nothing changes while the gate is off.
- While the gate is active, `/beta-agreement` displays the exact approved text, version, and effective date from the server. While inactive it says no beta agreement is currently published and renders no legal copy.
- Staging is validated with a disposable trader and test-mode Paystack checkout/webhook, then cleaned up; docs record the result without secrets or personal data.

## Acceptance criteria

| # | Criterion | Implementation | Verification |
| --- | --- | --- | --- |
| 1 | AI disclosure is accurate and present in both places: OpenCode inference API is named as sub-processor; DeepSeek extraction and Whisper transcription; only when deployment configures AI **and** the business owner enables it; provider receives pasted text/photo/voice; photos are not stored server-side. | `PRIVACY.md` What we collect + processor table; `client/src/routes/privacy.tsx` collection bullet + Who processes it. Preserve merged KYC wording. | Text review of both files; `/privacy` renders; grep confirms OpenCode/DeepSeek/Whisper and conditions. |
| 2 | Offline disclosure matches implementation: cached customers/locations/products, device-created invoices awaiting sync, queued cash/manual payments; explicitly no cached server invoice list/details. Stale “query persistence next” status is removed. | Privacy bullet in both files; cookie row; Help FAQ clarification; `tasks/beta-readiness.md`; `Guide.md`. | Diff review; `/privacy`, `/cookies`, Help text; no new caching code. |
| 3 | With `BETA_AGREEMENT_VERSION` unset/empty, registration, invitation acceptance, Google auth and agreement endpoint behave as before, with no checkbox and no new fields written. | Resolver returns disabled; optional request fields ignored; provider enabled normally; endpoint returns `{ enabled: false }`. | Disabled-path unit/integration tests plus existing `npm test`. |
| 4 | With the gate active and a valid approved catalog entry, registration and every invitation-acceptance join require an exact active version. Missing/wrong version returns `400` before creating a user/workspace or claiming an invitation; the invite stays pending. | Central agreement guard in `registerUserService` and `acceptTenantInviteService`; schema fields; controller passes field. | New service integration tests for missing, wrong, and matching versions on register, existing-account invite, and new-account invite. |
| 5 | Successful acceptance stores immutable evidence: `betaAgreementVersion` and server-time `betaAgreementAcceptedAt` on the user and (for invitation joins) the invitation. Invitation claim is atomic with evidence; failed downstream acceptance clears invitation evidence. Existing-user acceptance updates the user; export includes the fields. | User/invitation models; `claimInvite`/`releaseInvite`; service updates; `account.service.ts` invite select. | Integration tests inspect both collections, failure/cleanup path, and export payload. |
| 6 | No public page or API serves placeholder/draft legal text. Active endpoint/page serves only the configured immutable catalog document; invalid active config fails startup rather than silently disabling the gate. Version/effective date shown. | `server/src/libs/beta-agreement.ts` catalog initially empty; resolver throws on unknown configured version; `/v1/legal/beta-agreement`; `/beta-agreement` loading/disabled/error states. | Unit tests with injected fixture (never shipped); disabled HTTP/UI check; catalog contains no sample text. |
| 7 | There is no account-creation bypass while active: public Better Auth `/api/auth/sign-up/email` is blocked; Google provider is omitted server-side and `/v1/auth/providers` returns `google:false`; custom register/invite paths enforce. Existing Google sessions expire naturally. | Express guard before Better Auth handler; conditional provider registration; shared enabled check in providers controller. | Server tests where practical; code review; staging check once active (Google button absent, direct signup rejected). |
| 8 | Status docs are truthful: UptimeRobot/Sentry item marked done with pointer to operations runbook; beta agreement shown as plumbing/blocked on approved copy; offline scope final; mailbox/MX remains open. | `tasks/beta-readiness.md`, `tasks/beta-agreement.md`, `Progress.md`, `Guide.md`, `DEPLOY.md`, `.agents/memory/decisions.md`. | Diff review against `tasks/operations-runbook.md` §6 and current code. |
| 9 | Staging smoke runs only against staging with disposable trader/data and Paystack test mode; checkout + staging webhook success is observed; test data and test-mode subscription are cleaned up; only non-sensitive result metadata is recorded. | `tasks/smoke-test.md` procedure; execution after staging deploy. | Completed checklist in `tasks/smoke-test.md`/`tasks/beta-readiness.md` with date/commit/reference outcome, no PII/secrets. |
| 10 | Server/client checks pass and the new files are part of the test commands. | `server/package.json` test list; tests. | Commands below. |

## Proposed approach

### 1. Privacy and offline documentation first

- In `PRIVACY.md` and `client/src/routes/privacy.tsx`:
  - Add an **AI order capture (optional)** collection bullet: off unless the deployment configures AI and the business owner enables it; submitted text/photo/voice goes to the OpenCode inference API; DeepSeek extracts order details; Whisper transcribes voice notes; Ownashop does not store order photos on its servers; output is a draft the trader reviews.
  - Add **OpenCode inference API** to the processor list/table with the same conditions and model purposes. Keep existing Prembly/KYC text from PR #147 intact.
  - Add beta acceptance version/date to account data (and, if a retention row is added, keep it consistent across both files; user and invitation records are deleted with the account/business per existing deletion rules).
  - Rewrite the offline bullet to say: cached customers, locations and products; invoices created/saved on the device awaiting sync; queued cash/manual payments; an account marker; and **not** a copy of the server invoice list or invoice details. Retain clearing behaviour (sign-out, deletion, different account sign-in).
- Update `client/src/routes/cookies.tsx` `ownashop-offline` row to say it stores the catalogue and device-created outbox, not server invoice lists/details. Update the Help FAQ only if needed to state server invoices remain online-only.
- Update `tasks/beta-readiness.md` P1 offline item to the final scope (remove “query persistence is the next step”). This is a beta limit, not a pending task.
- Update `tasks/beta-readiness.md` item 5 to done using `tasks/operations-runbook.md` §6 (UptimeRobot API/web monitors, Sentry DSNs/rules/environments/source maps). Keep item 1 (mailbox/MX) and item 6 (real dispute) open.
- Update `Progress.md` where it says `/privacy` + `PRIVACY.md` still need the AI sub-processor entry, and document the new gate/offline state.

### 2. Beta agreement gate: config and immutable content

Create `server/src/libs/beta-agreement.ts` as the single source of truth.

- Add optional env `BETA_AGREEMENT_VERSION` to `server/src/config/keys.ts`.
- Types:
  - `BetaAgreementDocument`: `version`, `effectiveDate` (`YYYY-MM-DD`), `title`, `sections: { heading: string; paragraphs: string[] }[]`.
  - `ActiveBetaAgreement = { enabled: false } | ({ enabled: true } & BetaAgreementDocument)`.
- Keep an exported `BETA_AGREEMENT_DOCUMENTS` map **empty in this PR**. Do not copy the draft from `tasks/beta-agreement.md` or invent sample terms.
- `resolveBetaAgreement(configVersion, documents)`:
  - empty/unset version → `{ enabled: false }`;
  - matching version → `{ enabled: true, ...document }`;
  - configured non-empty version with no catalog entry → throw a startup configuration error.
- Call/validate this at server startup so an invalid env value cannot boot a half-gated server.
- `acceptsActiveVersion(active, submitted)` accepts when disabled, otherwise requires exact trimmed equality.
- The document is later supplied as a new immutable entry; once a version has been accepted, never edit that entry — publish a new version/effective date.

### 3. Public agreement status endpoint

- Add `GET /v1/legal/beta-agreement` (public, no auth, no-store) mounted before/alongside existing `/v1` routes.
- Body:
  - disabled: `{ success: true, message: "Beta agreement retrieved.", body: { enabled: false } }`;
  - active: `body: { enabled: true, version, effectiveDate, title, sections }`.
- Return 503/500 only on genuine failure; unknown env config is prevented at boot.
- No placeholder/draft content is returned while disabled. This one endpoint supplies the checkbox/page, so client and server never hold duplicate legal copy.

### 4. Server enforcement and evidence

**Models** (additive, optional; no migration needed because both schemas are `strict:false`/additive):

- `auth-user.model.ts`: `betaAgreementVersion?: string`, `betaAgreementAcceptedAt?: Date`.
- `invitation.model.ts`: same two fields, distinct from existing `acceptedAt`.

**Registration — `POST /v1/auth/register`**

- Add optional trimmed, bounded `betaAgreementVersion` to server `signUpSchema` (keep `z.object`, not strict, for compatibility) and client `signUpSchema`.
- In `registerUserService`, take an optional active-agreement override (defaults to the runtime resolver; used only by tests). Validate before account lookup. If active and missing/mismatch: return `400` with `"Review and accept the current Beta Agreement to continue."` without creating anything.
- On successful new-user creation, set both user fields with the same server timestamp. Keep the generic success response for new and duplicate emails; do not update acceptance evidence on a duplicate unauthenticated registration.
- Pass the accepted version into the Better Auth signup flow only as needed; the authoritative stored fields remain the Mongoose update for app paths.

**Invitation acceptance — `POST /v1/invites/accept`**

- Add the optional bounded field to strict `acceptTenantInviteSchema`; pass it from `invite.controller.ts`.
- In `acceptTenantInviteService` (same optional active override for tests), validate immediately after token/expiry checks and before claims/user creation. Missing/mismatch → `400`, invite remains `pending`, no member/user changes.
- Extend `claimInvite` to accept evidence and set `status: "accepted"`, `acceptedAt`, `betaAgreementVersion`, `betaAgreementAcceptedAt` in one atomic update. Extend `releaseInvite` to `$unset` the two agreement fields as well as `acceptedAt`.
- On every successful acceptance path under an active gate (existing user joining, new user joining, already-member short-circuit), write the same evidence to the invitation and update the affected user's evidence with the same timestamp. Keep current membership/onboarding logic unchanged. If downstream work fails, current compensating release must clear invitation evidence.
- When disabled, write no agreement fields.

**No bypasses**

- Public Better Auth email signup: add an Express guard before `app.all("/api/auth/{*any}", ...)` that rejects `POST /api/auth/sign-up/email` while the gate is active with the normal error shape. Internal `auth.api.signUpEmail` from our services does not pass through HTTP, so custom registration/invite and admin staff creation are unaffected.
- Google OAuth: explicit decision — while active, omit `google` from `betterAuth({ socialProviders })` and make `/v1/auth/providers` return `google:false` using the same gate. Existing Google sessions continue until expiry, but no new Google login/account creation can bypass acceptance. Document that Google sign-in is unavailable while the gate is active.

**Export**

- User export already returns the full user record, so the fields are included. Add `betaAgreementVersion` and `betaAgreementAcceptedAt` to the invitation projection in `account.service.ts`; update types/tests accordingly.

### 5. Client UX

- Add `client/src/features/legal/api.ts` with a public `getBetaAgreementQuery` (short/no stale cache, retry false) and shared response types in `client/src/types.d.ts`.
- Add `client/src/features/legal/beta-agreement-consent.tsx`: accessible checkbox/touch target + link to `/beta-agreement`, showing version/effective date when active. When disabled render nothing; on loading/error keep submit blocked and show retry text.
- Registration page (`auth/register`): when enabled, require the checkbox, hide Google even if stale, include `betaAgreementVersion` in the register payload. When disabled, unchanged.
- Invitation page (`invite/accept`): show/require the same checkbox for the signed-in existing-account join and the new-account form; send version with accept payload. Logged-out existing accounts continue through login and accept after returning.
- Add public `/beta-agreement` route/page (`routes/beta-agreement/index.tsx`) with route `handle.seo`. It renders loading, unavailable-when-disabled, error/retry, and active document states in `privacy.tsx`-style typography. Do not add a permanent footer link while inactive; forms link to it only when active.
- All acceptance timestamps are generated server-side; client only sends the active version string.

### 6. Activation and publication procedure (after this PR)

1. Merge/deploy plumbing with `BETA_AGREEMENT_VERSION` unset. Confirm disabled flow and no public legal copy.
2. When counsel supplies final wording and version/effective date, add the immutable catalog entry in a follow-up commit (with owner approval), deploy with env still unset.
3. Set `BETA_AGREEMENT_VERSION=<approved-version>` on **staging** first. Verify `/beta-agreement` exact text, checkbox on both flows, 400 on missing/wrong version, evidence in user/invitation, export fields, direct signup blocked, Google absent.
4. Set the same env in production only after staging passes and owner approves. Rollback is unsetting the env and restarting; accepted evidence remains as historical records. A new version gets a new catalog entry; there is no retroactive prompt in this scope.

### 7. Staging smoke plan (temporary data, Paystack test mode)

Preconditions: staging client/API deployed (`https://ownashop-preview.vercel.app`, `https://ownashop-staging.onrender.com`), `/health/ready` healthy, client points at staging API, Paystack **test mode** configured with webhook `https://ownashop-staging.onrender.com/webhooks/paystack`, and an owner-controlled temporary email alias plus test phone available. Do not inspect or print secrets; do not use production keys, real cards, or real customer data. Keep the beta gate unset unless counsel-approved copy exists; never use placeholder text to test it.

1. **Privacy/legal render:** open `/privacy` and `/cookies`; confirm OpenCode/DeepSeek/Whisper conditions, “does not store photos server-side”, and no-server-invoice-cache wording. Open `/beta-agreement`; confirm disabled state if gate off (or exact approved text if counsel copy is active). Check `/beta-agreement` is not linked from forms while disabled.
2. **Disposable trader:** register with a unique test alias, verify email, complete minimal onboarding, create a test product/customer/invoice. Use clearly labelled smoke-test names.
3. **Paystack test-mode checkout + webhook:** open the temporary invoice's public pay link, pay with a documented Paystack test card, confirm callback shows success only after verification, and check Paystack test-mode delivery shows `200` from the staging webhook. Confirm the invoice and payment are marked paid exactly once; resend/duplicate webhook must not duplicate money. If the existing subscription onboarding is also tested, follow `tasks/smoke-test.md` §4 with test mode and verify status/period end.
4. **Gate check (only after approved copy):** register with checkbox, confirm version/date on user; invite a temp account and accept with checkbox, confirm both user and invitation evidence; confirm missing checkbox blocks UI and wrong version returns 400 without consuming invite; confirm Google button is absent.
5. **Cleanup:** remove the temp staff member, revoke pending invite, delete the temp owner via account deletion (password + `DELETE` confirmation), cancel any test-mode subscription created, and verify login fails. Do not delete/alter anything in production. Record date, commit, environment, and pass/fail/reference result only — no email, phone, card, or secret.
6. Record outcomes in `tasks/smoke-test.md` and update the beta checklist; any failure gets an open blocker note.

## Files likely to change (with reason)

**Server**

- `server/src/config/keys.ts` — optional `BETA_AGREEMENT_VERSION` env.
- `server/src/libs/beta-agreement.ts` (new) — types, empty approved-document catalog, resolver, startup validation, acceptance matcher.
- `server/src/services/legal.service.ts`, `controllers/legal.controller.ts`, `routes/legal.routes.ts` (new) — public read-only agreement status endpoint.
- `server/src/app.ts` — mount `/v1/legal`; guard direct public `/api/auth/sign-up/email` when active.
- `server/src/config/auth.ts` — omit Google provider while gate active.
- `server/src/controllers/auth.controller.ts` — providers response respects gate.
- `server/src/models/auth-user.model.ts`, `models/invitation.model.ts` — acceptance version/timestamp fields.
- `server/src/libs/validations.ts` — optional bounded agreement version on registration and invite-accept schemas.
- `server/src/services/auth.service.ts` — enforce/record on registration; injectable active document for tests.
- `server/src/services/invite.service.ts` — enforce on all acceptance paths; claim/release/evidence; user update.
- `server/src/controllers/invite.controller.ts` — pass agreement version through.
- `server/src/services/account.service.ts` — include invitation acceptance evidence in export.
- `server/src/libs/beta-agreement.test.ts` (new), `server/src/tests/beta-agreement.integration.test.ts` (new) — unit/service coverage.
- `server/package.json` — add new tests to the explicit `npm test` list.

**Client**

- `client/src/types.d.ts` — beta agreement document/status response and request field types.
- `client/src/lib/validations.ts` — optional bounded version in `signUpSchema` (and shared invite payload typing as needed).
- `client/src/features/legal/api.ts`, `client/src/features/legal/beta-agreement-consent.tsx` (new) — query hook + required checkbox/link component.
- `client/src/routes/auth/register/index.tsx` — checkbox/version payload, active-state handling, Google hidden while active.
- `client/src/routes/invite/accept/index.tsx` — checkbox/version on existing-account and new-account acceptance.
- `client/src/routes/beta-agreement/index.tsx` (new), `client/src/routes/index.tsx` — public page and route/SEO.
- `client/src/routes/privacy.tsx` — AI, offline, beta evidence disclosures; keep KYC copy.
- `client/src/routes/cookies.tsx` — explicit no server invoice list/detail caching in IndexedDB row.
- `client/src/routes/dashboard/help.tsx` — one-sentence clarification that server invoices remain online-only (optional, if current FAQ reads ambiguously).
- `client/src/lib/validations.test.ts` — validate optional version field.

**Docs / memory**

- `PRIVACY.md` — AI sub-processor/collection, offline scope, beta acceptance data.
- `tasks/beta-agreement.md` — record implemented version/evidence fields, activation gate, Google decision, publication checklist; keep draft legal text/markers unapproved.
- `tasks/beta-readiness.md` — monitoring done, offline scope final, beta agreement status, mailbox/dispute remain open.
- `tasks/smoke-test.md` — temporary-data/test-mode smoke procedure and result record.
- `DEPLOY.md` — env var, startup fail-closed behaviour, staged activation/rollback, Google-disabled notice.
- `Progress.md` and `Guide.md` — current-state/API/offline/AI privacy updates.
- `.agents/memory/decisions.md` — durable decisions: offline scope, versioned gate/evidence, server-side immutable copy, Google tradeoff, test-mode-only smoke. Add lessons only if implementation uncovers a correction.
- Do not modify `AGENTS.md`.

## Contracts touched (API, types, schema, permissions)

- **Env:** optional `BETA_AGREEMENT_VERSION`; unset = disabled, invalid non-empty = boot failure.
- **New public HTTP:** `GET /v1/legal/beta-agreement` → `200` with disabled or active document shape; no auth; no-store.
- **Registration body:** adds optional `betaAgreementVersion` (trimmed, max ~64). Existing non-strict schema and response shape/messages stay compatible.
- **Invite acceptance body:** strict schema adds optional `betaAgreementVersion`; response shape unchanged. Active gate adds `400` validation failure before side effects.
- **User/invitation storage:** optional `betaAgreementVersion: string`, `betaAgreementAcceptedAt: Date`; additive, no migration.
- **Export:** own `account` object already includes new user fields; business `invites` adds both fields; update invitation `.select()`.
- **Auth providers:** `google` remains boolean; `true` only when credentials exist and gate is off. Provider callback/sign-up unavailable while active.
- **Direct Better Auth endpoint:** `POST /api/auth/sign-up/email` blocked only while gate active; internal API calls unaffected.
- **Permissions:** no new authenticated permissions or tenant data exposure. Public legal endpoint reveals only the approved public document/status.
- **Cache:** agreement endpoint and any acceptance responses are not cached; no change to cache rules for existing routes.

## Test plan (first failing test where it applies)

1. **First failing unit tests** in `server/src/libs/beta-agreement.test.ts`:
   - unset/empty version returns disabled; matching fixture returns active document; wrong submitted version fails; non-empty unknown config version throws; exported production catalog contains no placeholder document.
   - Run `npx tsx --test src/libs/beta-agreement.test.ts` first; confirm failures before implementation.
2. **Service/integration tests** in `server/src/tests/beta-agreement.integration.test.ts` (skips without `TEST_MONGO_URI`; CI provides MongoDB):
   - disabled register/invite flows write no agreement fields;
   - active register missing/mismatch returns 400 and creates no user/workspace; matching stores version + server timestamp and keeps generic response;
   - active existing-user and new-account invite missing/mismatch returns 400 with invitation still pending; matching joins and records same version/timestamp on user and invitation; claiming failure/cleanup releases evidence;
   - already-member acceptance path under active gate records evidence without duplicating membership;
   - account export includes user fields and invitation fields.
   - Use an injected fixture document in service calls; do not add fixture copy to the production catalog.
3. **Client tests:** add schema cases in `client/src/lib/validations.test.ts` for optional/bounded version; keep server/client schemas in sync. Add focused component/helper tests if the consent state helper is extracted (active requires checked; disabled does not block).
4. **Regression:** full server suite, including `http-core.integration.test.ts` registration, existing invite tests, account deletion/export, and `operations-health`; client lint/build/test.
5. **Manual staging smoke:** exact procedure in approach §7; gate-active staging checks only after approved copy exists. Do not use draft text as test data.

## Verification commands

From `server/`:

```bash
npx tsc --noEmit -p src/tsconfig.json
npm test
# targeted first-failing test while developing:
npx tsx --test src/libs/beta-agreement.test.ts
```

`npm test` only runs files explicitly listed in `server/package.json`; append the new test files there. Integration files skip locally unless `TEST_MONGO_URI` is set; CI runs them against MongoDB.

From `client/`:

```bash
npm test
npm run lint
npm run build
```

From the repo root after changes:

```bash
git diff --check
git status --short   # confirm only intended files; pre-existing AGENTS.md must not be staged/edited
```

Completion also requires the staging smoke record (manual, no command) and confirmation that no approved text was invented or exposed while disabled.

## Risks

- **Google users:** enabling the gate disables all Google sign-in, not just new sign-ups, because there is no safe way to collect acceptance before the OAuth callback creates a user/workspace. Existing Google users would be blocked until the gate is turned off or a post-OAuth interstitial is built. Mitigation: explicit owner acceptance before activation and clear deploy docs; keep gate off otherwise.
- **Bypass paths:** Better Auth's native email signup and Google OAuth could circumvent app-level checks. Mitigation: Express guard on `/api/auth/sign-up/email`, conditional provider registration, and provider endpoint aligned.
- **Startup misconfiguration:** enabling env before adding approved catalog entry would fail boot. Mitigation: deploy code unset, add approved entry, then set env on staging first; document rollback.
- **Stale clients/deploy order:** old browser bundles may not send the new field once enabled. Mitigation: deploy client/server support before activation; server returns a clear 400; refresh resolves.
- **No retroactive consent/version updates:** existing accounts and users who accepted v1 are not prompted when v2 goes live. Mitigation: explicitly limit beta scope; future re-consent is separate work if needed.
- **Evidence consistency:** invitation claim and user evidence updates are not one DB transaction. Mitigation: validate before claim, set invitation evidence atomically, preserve compensating release to unset fields, and test failure/side effects.
- **Legal copy drift:** storing copy only in client would risk version/content mismatch. Mitigation: server catalog is source of truth; versions immutable; tests use fixtures; public page fetches same endpoint.
- **Privacy claims overreach:** OpenCode/DeepSeek/Whisper retention and international transfer terms are not verified here. Mitigation: describe only known data flow and conditions; legal review of provider terms remains an open item.
- **Staging smoke misuse:** real credentials/cards or leftovers could leak or distort staging. Mitigation: disposable alias/data, Paystack test mode only, no secret/PII logging, cancel test subscription and delete account.
- **Offline scope creep:** removing stale “query persistence next” must not be read as approval to cache financial records. Mitigation: explicit docs, no client caching code changes, acceptance check.

## Assumptions

- The gate applies to both direct email/password registration and all invitation acceptance joins, not only invitation-only beta onboarding.
- Existing accounts/sessions are not retroactively gated; only new account creation and invitation joins are checked while active.
- Disabling Google sign-in while active is acceptable for this beta phase; no post-OAuth acceptance flow is in scope.
- Agreement copy lives in a server-side immutable catalog and is served by one public endpoint. The initial catalog is empty; tests inject fixtures.
- `BETA_AGREEMENT_VERSION` is the only activation switch; there is no separate client flag or database admin publish UI.
- Accepted versions/timestamps are server-clock values; invitation and user records for one acceptance share the same timestamp.
- All staging work is test mode/temporary data; no production environment or production Paystack/live user data changes are authorized.
- `tasks/operations-runbook.md` §6 is the current truth for monitoring setup; `tasks/beta-readiness.md` is stale there and is the file to correct.

## Open questions

1. **Blocking activation only:** When will the owner supply counsel-approved final wording, version identifier, effective date, and confirm resolution of `[OWNER]`/`[LEGAL]` markers? Until then, ship plumbing with the catalog empty and gate disabled; do not publish.
2. **Google tradeoff:** Confirm disabling Google sign-in while the gate is active is acceptable. If Google must remain usable, add a post-OAuth acceptance interstitial as separate scoped work.
3. **Scope confirmation:** Confirm direct email/password registration should be gated too (proposed yes) and that existing users are not retroactively prompted on version changes.
4. **Operations blockers:** `privacy@ownashop.com` (and support address handling) still needs mailbox/MX before beta users are told about it; this is not solved by code. Real Paystack production dispute testing remains a separate P0.
5. **Sub-processor diligence:** Legal should confirm OpenCode/DeepSeek/Whisper data-processing, retention, and cross-border terms before real AI capture is enabled in production; these docs only state the known flow and conditions.

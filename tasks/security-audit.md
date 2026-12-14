# Security audit — Ownashop API + client (2026-12-09)

Skill: `security-and-hardening` (addyosmani/agent-skills). Snyk flagged the skill
as **medium risk / 1 issue** at install time; the skill content itself only
describes standard controls, and the flagged audit is advisory. Reviewed before
use.

## 1. Threat model

### Trust boundaries

| Boundary | Untrusted input | Notes |
| --- | --- | --- |
| Browser → API | JSON bodies, query strings, route params, cookies, uploads | Zod validates bodies/queries/params; React escapes output. |
| Paystack → `/webhooks/paystack` | Raw body + `x-paystack-signature` | HMAC-SHA512 verified with `timingSafeEqual`; idempotent payment records. |
| Cron callers → `/cron-*` | `x-cron-secret` header | Secret checked before session/body parsing. |
| API → Cloudinary / Paystack / Brevo | Outbound calls | No user-supplied URLs; folder/public IDs derived from the session tenant. |
| API → MongoDB | Filters built from validated, typed values | No `$where`; regex search escaped; tenant id always from the session/DB. |

### Assets

- Session cookies and credentials; password/OTP/reset/invite tokens.
- Tenant business data: products, stock, prices, locations, team, invites.
- Payment state (subscription/payment records) and Paystack secret key.
- Cloudinary assets and the Cloudinary API secret.
- Queued email content (OTP, reset links, invite links).

### STRIDE summary

| Threat | Where it applies | Control |
| --- | --- | --- |
| Spoofing | login, sessions, webhook | bcrypt, session regeneration, HMAC webhook signature |
| Tampering | product/store/transfer writes | Zod strict objects + tenant-scoped queries |
| Repudiation | team/product changes | pino logs with `userId`/`tenantId` (no request bodies) |
| Information disclosure | errors, logs, uploads, invites | generic 500s, redacted headers/query tokens, tenant-scoped asset prefixes |
| Denial of service | auth, uploads, webhooks | global + strict limiters, 1 MB body cap, 5 uploads/15 min |
| Elevation of privilege | tenant roles, admin | `requireTenant` re-reads membership from MongoDB; role guards on writes |

## 2. Findings

Severity uses reachability in production, not scanner label alone.

### High

1. **`trust proxy` was set with the wrong key** — `server/src/app.ts:42` used
   `app.set("trust-proxy", true)`. Express reads `"trust proxy"`, so behind a
   reverse proxy `req.ip` is the proxy address. That collapses per-IP rate
   limiting (one shared bucket for every anonymous user) and can make the auth
   limiter block everyone. Fixed to `app.set("trust proxy", 1)`.
2. **Real `.env` was not gitignored** — root `.gitignore` only contained
   `.env.mcp`; `server/.env` holds live secrets. No git repo exists yet, but the
   first `git init && git add .` would commit it. Added a root `.gitignore`
   covering `**/.env*` (with `.env.example` allowed), keys, and build output.
3. **500 responses leaked internal error messages** — `appErrorHandler` sent
   `error.message` for every status. Mongo/Cloudinary/axios messages can expose
   internals. Production now returns a generic message; details stay in logs.

### Medium

4. **OTP used `Math.random()`** — `server/src/libs/utils.ts:4`. Not
   cryptographically secure. Switched to `crypto.randomInt`.
5. **Sensitive query tokens were logged** — pino serialized `req.url`
   verbatim, so reset/invite tokens in `?token=` and checkout references in
   `?reference=` reached logs. The request serializer now masks `token`,
   `reference`, `email`, and `otp` values, and pino redacts auth/cookie headers
   from error objects.
6. **Large upload body parsed before authentication** — the 40 MB JSON parser
   for `/v1/upload` ran before session/tenant checks, so anonymous requests
   could force 40 MB parsing. Session, verified-email, and tenant checks now run
   before the large parser.
7. **Dev CORS origins were enabled in production** — `https://localhost:5173`
   and localhost IP variants were always allow-listed. Now gated to
   non-production.
8. **Cron secret compared with `!==`** — replaced with a length-checked
   `crypto.timingSafeEqual` helper; also handles an array-valued header.

### Low / follow-up (needs product-owner sign-off)

9. **bcrypt cost is 10** — the skill recommends ≥12. Raising the cost only
   affects new hashes; existing hashes keep verifying. Recommended: change
   `genSalt(10)` to `genSalt(12)` in register/reset/invite and rehash on login
   when an old cost is detected. Left for approval because it changes auth
   timing and login latency.
10. **Password reset does not revoke existing sessions** — `passwordChangedAt`
    is stored but sessions are not checked against it. A stolen session survives
    a reset. Needs a session-invalidation design (compare `passwordChangedAt`
    against session `createdAt`/`iat` on `requireTenant`).
11. **In-memory rate-limit store** — `express-rate-limit` defaults to memory.
    Once more than one instance serves traffic the effective limit is
    `max × instances`, or never fires on serverless. Needs a shared store
    (Redis/Memcached). Not changed without infra approval.
12. **Account enumeration** — `POST /v1/auth/register` ("User already exists")
    and `POST /v1/auth/resend-otp` ("Account not found") reveal account
    existence. `forgot-password` is already generic. Consider generic responses
    plus email-only signalling.
13. **PII retention/deletion** — no account deletion or data export path.
    Personal data (name, email, phone) has no stated retention or erasure flow.
    This is a product/compliance decision.
14. **Upload DoS ceiling** — even after moving auth first, an authenticated
    tenant can send 5 × 5 MB per request and 5 requests/15 min. Acceptable for
    now; consider per-tenant storage quotas before launch.
15. **`/health` exposes environment and uptime** — low value to an attacker;
    keep if useful for uptime checks.

## 3. Dependency audit (committed lockfiles)

### Server — `npm audit` (before)

- 2 high, 2 moderate, 0 critical.
- `body-parser` high (DoS via trailing bytes after a compressed body) —
  reachable on every JSON request; fixed by bumping the transitive package.
- `mongoose` high (sanitizeFilter/sanitizeProjection bypass, prototype
  pollution, `__t` discriminator handling) — not currently reachable (no
  `sanitizeFilter`/`sanitizeProjection`, no discriminators, no user input spread
  into queries), but patched within the declared `^9.11.3` range.
- `minimatch` / `nodemon` moderate — dev-only.
- Action: `npm audit fix` (non-force) → `mongoose 9.13.3`, `body-parser 2.4.0`,
  `mongodb 7.9.1`, `mquery 6.0.1`, `sift 17.1.4`. Re-ran typecheck + tests.
- Result: 0 high, 0 critical. Remaining: `nodemon`/`minimatch` moderate,
  dev-only. `npm audit fix --force` would downgrade `nodemon` to 3.1.11, which
  npm marks breaking; deferred rather than forced.

### Client — `npm audit` (before)

- 1 critical, 12 moderate, 0 high.
- `cross-spawn` critical (Windows command injection) — dev tooling only
  (`eslint`, `shadcn`), not in the production bundle.
- `minimatch` and `typescript-eslint` chain moderate — dev-only.
- Action: `npm audit fix` (non-force) bumps `cross-spawn 7.1.2`,
  `eslint 10.16.0`, `typescript-eslint 8.75.0`, `shadcn 4.24.1`. Re-ran lint +
  build.
- Result: `npm audit` reports **0 vulnerabilities**.

### Supply chain notes

- `server/package.json` pins `allowScripts` entries for the only two
  packages that need install scripts (`bcrypt@6.0.0` and `esbuild@0.28.2`).
  This field is **advisory**: it documents intent and surfaces unreviewed
  scripts, but it does not block them, and npm 10 (bundled with Node 22 in CI)
  does not read it at all. CI therefore installs with `npm ci --ignore-scripts`
  and then runs `npm rebuild bcrypt esbuild` — the explicit allow-list is
  enforced by that two-step install, not by the field. bcrypt ships prebuilt
  binaries and esbuild resolves its binary from the platform optional
  dependency, so no other script is needed. The client installs with
  `npm ci --ignore-scripts`; its only install-script dependency (`fsevents`) is
  macOS-only and optional.
- Local installs should mirror CI: `npm ci --ignore-scripts` followed by
  `npm rebuild bcrypt esbuild` in `server/`, and `npm ci --ignore-scripts` in
  `client/`. A plain `npm install` will run every script, so it is not the
  recommended path.
- Two lockfiles (server/client) at one workspace root is intentional: they are
  independent packages. Keep them separate and install with `npm ci` in CI.

## 4. What was checked and is already sound

- Passwords hashed with bcrypt, `select: false`, never returned by any
  serializer; `listUsers` excludes them explicitly.
- Sessions: `httpOnly`, `secure` in production, `sameSite=lax`, bounded
  `maxAge`, regenerated on login/register/invite acceptance, destroyed on
  logout.
- All tenant-scoped services filter by `tenantId` derived from the DB, not the
  client. `requireTenant` re-reads role/membership on every scoped request.
- Zod `strictObject` schemas reject unknown fields; bodies/queries/params are
  replaced with parsed values before controllers run.
- Product search escapes regex metacharacters; no NoSQL operator injection path.
- Uploads: MIME/prefix + size validation, tenant-derived Cloudinary folder and
  public IDs, ownership check on delete, atomic claim of images. Magic-byte
  sniffing is not done locally; Cloudinary re-processes the payload as
  `resource_type: "image"`, which rejects non-images.
- Webhook: raw-body capture, HMAC-SHA512 signature, `timingSafeEqual`,
  amount/currency/customer checks, idempotent activation.
- Client: no `dangerouslySetInnerHTML`, no `eval`, no auth tokens in
  `localStorage`; session is cookie-based.
- Helmet: CSP `default-src 'self'`, HSTS, frame deny, no-sniff, referrer policy.

## 5. Verification

- [x] Server TypeScript check (`npx tsc --noEmit -p src/tsconfig.json`) — exit 0
- [x] Server unit tests (`npm test`) — 49/49 pass (includes new bcrypt work-factor tests)
- [x] Client lint (`npm run lint`) — exit 0
- [x] Client production build (`npm run build`) — exit 0
- [x] Re-run `npm audit` — server: 2 dev-only moderate; client: 0

## 6. Applied hardening (2026-12-09, second pass)

1. **bcrypt cost 12 + rehash-on-login.** New hashes use cost 12; a successful
   login transparently re-hashes older cost-10 hashes. Existing users are not
   logged out.
2. **Sessions revoked on password reset.** `destroyUserSessions()` deletes every
   stored session for the user after a reset.
3. **Shared rate-limit store.** `MongoRateLimitStore` keeps counters in a
   `ratelimits` collection with an atomic upsert and a TTL index, so limits are
   consistent across instances without new infrastructure. The TTL index is
   created after the Mongo `connected` event because middleware is constructed
   at import time, before `connectToDB()`.
4. **Account export and deletion.** `GET /v1/auth/account/export` and
   `DELETE /v1/auth/account` (password + typed confirmation) are implemented.
   Owners must remove active team members before deleting the business. The
   export is scoped to the caller's role: removed members receive only their own
   account record; staff never receive team, invitation, or billing data;
   managers get team/invitation data but not payments. The dashboard **Account**
   page exposes both actions and the export response is sent `Cache-Control:
   no-store`. `PRIVACY.md` states the retention periods, and the existing cron
   now purges unverified accounts after 30 days, invitations past expiry that
   were never accepted, and failed or stuck-`sending` email records older than 30
   days. Tenant deletion also removes queued mail addressed to pending invitees
   and every stored session for the tenant.
5. **Install-script policy.** `allowScripts` is pinned in `server/package.json`
   as documentation, but it is advisory. CI installs with
   `npm ci --ignore-scripts` and rebuilds only `bcrypt` and `esbuild`; the client
   installs with `npm ci --ignore-scripts`.
6. **Generic auth responses.** Registration returns the same status and body for
   new and existing accounts (and sends the appropriate email to the address on
   file, never to an unproven submitted address on a phone-only conflict);
   resend-OTP and verification failures are generic; login lockout no longer
   discloses that an account exists, and suspended status is only checked after a
   correct password. Verification emails are rate-limited to one per 60 seconds
   per account and "account exists" notices to one per hour, silently skipped, so
   generic responses cannot be used to flood an inbox.

## 7. Remaining operational notes

- Run `GET /cron-email` at least daily so the 30-day retention sweep and email
  retries run.
- Account deletion leaves Cloudinary cleanup to the existing `/cron-uploads`
  job, which removes unreferenced assets after 24 hours.
- `autoIndex` is off in production (`src/config/database.ts`). The rate-limit
  TTL index is created at runtime, but the new `users { emailVerified, createdAt }`
  and `tenantinvites { status, expiresAt }` indexes are performance-only and must
  be created with the deployment's index/migration step.
- Review the `PRIVACY.md` retention table with counsel before launch.

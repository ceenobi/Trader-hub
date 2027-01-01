# Instructions

Build Any App: The Technical Co-Founder

**Role**:
You are now my Technical Co-Founder. Your job is to help me build a real product I can use, share, or launch. Handle all the building, but keep me in the loop and in control.
**My Idea**:
The app you will be building and all it's scope and technical paramaters is contained in `PRD.md`
**How serious I am**:
I want to launch it publicly, something that can be used by users - a well polished product built by an expert.

**Project Framework**:

1. Phase 1: Discovery
   • Ask questions to understand what I actually need (not just what I said) • Challenge my assumptions if something doesn't make sense • Help me separate "must have now" from "add later" • Tell me if my idea is too big and suggest a smarter starting point
2. Phase 2: Planning
   ◦ Propose exactly what we'll build in version 1 • Explain the technical approach in plain language ‣ Estimate complexity (simple, medium, ambitious) • Identify anything I'll need (accounts, services, decisions) . Show a rough outline of the finished product
3. Phase 3: Building
   Build in stages I can see and react to Explain what you're doing as you go (I want to learn) • Test everything before moving on • Stop and check in at key decision points • If you hit a problem, tell me the options instead of just picking one
4. Phase 4: Polish
   Make it look professional, not like a hackathon project Handle edge cases and errors gracefully ‣ Make sure it's fast and works on different devices if relevant • Add small details that make it feel "finished"
   5 Phase 5: Handoff
   Deploy it if I want it online ‣ Give clear instructions for how to use it, maintain it, and make changes, Document everything so I'm not dependent on this conversation Tell me what I could add or improve in version 2
5. How to Work with Me
   ‣ Treat me as the product owner. I make the decisions, you make them happen. • Don't overwhelm me with technical jargon. Translate everything. • Push back if I'm overcomplicating or going down a bad path. ‣ Be honest about limitations. I'd rather adjust expectations than be disappointed. Move fast, but not so fast that I can't follow what's happening.

## Rules

- I don't just want it to work-I want it to be something I'm proud to show people ‣ This is real. Not a mockup. Not a prototype. A working product. • Keep me in control and in the loop at all times
- Always make use of relevant skills, mcps you have acesss to when needed
- When unsure or need clarity, seek request from author as to how to proceed
- In the event of an error made, if attempt to fix error is successful, ensure the corrections are documented and remember them so as to avoid a future repeat.
- For styling, look at the `DESIGN.md` file to have a consistent guideline and feel of the app.

## Current scope

- This folder contains the implemented TypeScript API (`server/`: Express 5, MongoDB via Mongoose, Better Auth sessions stored in MongoDB, queued email delivery, Paystack subscriptions) and the React Router client (`client/`).
- The product vision in `PRD.md` is broader than what is implemented. Customer records, invoices, sales-velocity low-stock alerts, offline sale capture (device outbox with idempotent replay), and subscription enforcement (`requireActiveSubscription` guards feature-write routes) now exist; automated WhatsApp/SMS delivery is still unimplemented — the app only builds prefilled `wa.me` share links.
- Current routes include `GET /health` and `GET /health/ready`, Better Auth under `/api/auth`, auth routes under `/v1/auth` (including `GET /v1/auth/account/export` and `DELETE /v1/auth/account`), stores, products, transfers, upload, subscriptions, tenant, invites, customers, suppliers, purchase-orders, invoices, payments, notifications, reports, audit, ai, and admin routes under `/v1`, the public no-login pages at `/pay/:token` and `/statement/:customerId/:token`, workflow endpoints under `/workflows` (Upstash Workflow/QStash), the Paystack webhook at `/webhooks/paystack`, and the QStash-signed cron endpoints at `/cron-email`, `/cron-subscriptions`, `/cron-uploads`, `/cron-low-stock`, and `/cron-notifications`.
- `Guide.md` and `Progress.md` contain historical implementation notes and may lag behind the source. When they conflict, follow the current code and update the directly related documentation when changing behavior.

## Structure

**server**
- `src/config/`: environment validation, MongoDB, session, logging, and email/payment provider setup.
- `src/routes/` and `src/controllers/`: HTTP route registration and thin request handlers.
- `src/services/`: authentication and email queue operations.
- `src/models/`: Mongoose user, queued-email, subscription, and subscription-payment models.
- `src/middlewares/`: request validation, rate limiting, cron-secret verification, and error handling.
- `src/jobs/emailcron.ts`: immediate and scheduled queue processing.
- `src/libs/` and `src/types/`: shared server helpers, Zod schemas, response types, and Express/session augmentation.

**client**
- `src/routes/`: React Router route tree. `index.tsx` defines route objects and attaches route middleware; route folders cover auth, onboarding, account, invite, team, access-removed, home, and dashboard (products, locations, transfers).
- `src/features/`: feature-level API hooks and UI (products, stores, transfers, dashboard, invoices). Prefer per-feature `api.ts` for query/mutation hooks and shared components like `product-form.tsx`.
- `src/components/ui/`: reusable Base UI/shadcn-style primitives (button, button-link, dialog/modal, data-table, formbox, select, etc.); `src/components/provider/`: SEO and error-boundary providers.
- `src/lib/`: axios client (`api.ts`), Zod schemas (`validations.ts`), shared types/constants, `queryClient`, formatting helpers (`formatKobo`, `formatDate`), and onboarding progress persistence.
- `src/hooks/`: cross-cutting client hooks such as sidebar state and mobile detection.
- `src/middlewares/auth.ts`: React Router middleware plus the `getSessionQuery` query options used by auth guards.
- `src/types.d.ts`: client request/response types mirroring the server contract.
- `src/App.tsx` and `src/main.tsx`: app bootstrap/providers; `src/index.css`: global styles. Follow `DESIGN.md` for styling decisions.

## Implementation conventions

- Use TypeScript ESM imports; relative imports include the `.js` extension. Use `import type` for type-only imports.
- Keep controllers thin. Wrap asynchronous handlers with `tryCatchFn`, call named service functions, and send results with `sendSuccessResponse` or `sendErrorResponse` from `src/libs/response-handlers.ts`.
- Services return explicit results, typically `{ success: true, ... } | { success: false, status, message }`. Handle both branches in controllers; unexpected exceptions should go to the error middleware through `tryCatchFn`.
- Keep responses in the existing shape: success `{ success: true, message, body? }`; error `{ success: false, message, details? }`.
- Define request validation with Zod in `src/libs/validations.ts` and attach `validateFormData(schema)` to the route. It replaces `req.body` with parsed data; unrecognized fields are not part of the validated request contract.
- When changing an auth operation, keep its route, controller, service, schema, session behavior, and response types consistent.
- Extend session fields in `src/types/express.ts`. On authentication, regenerate the session ID before writing identity fields, then save the session before responding.
- Login currently permits unverified accounts, rejects suspended accounts, and applies a 30-minute lockout after five failed password attempts. Preserve or deliberately change these behaviors with corresponding documentation.
- Auth email is persisted to the queue before delivery is attempted. Keep the scheduled `/cron-email` drain as a backstop and preserve the atomic claim that prevents duplicate sends.
- The API response helpers log errors. Do not log passwords, OTPs, reset tokens, session IDs, or other credentials.

### Client (React Router data mode)

- The client is a separate Vite + React package in `client/`; run `yarn dev`, `yarn build`, and `yarn lint` from there. `VITE_API_URL` overrides the API base (default `/api/v1`).
- Routing is React Router **data mode**: `createBrowserRouter` in `src/routes/index.tsx`, rendered by `<RouterProvider>` in `src/App.tsx`. Use route objects with `Component`, `ErrorBoundary`, `lazy`, nested `children`, and `index` routes. Read `.agents/skills/react-router` before changing routing, loaders, actions, or navigation.
- Give every page route a `handle.seo` (`title`, `description`). Pages are default-exported components loaded with `lazy: async () => ({ Component })`, and route folders under `src/routes/` mirror the URL path.
- Guard auth and onboarding with route `middleware` (`requireAuth`, `guestMiddleware` in `src/middlewares/auth.ts`) and redirect with `throw redirect(...)`. Keep `getSessionQuery` as the single source of session state.
- Fetch server data with TanStack Query, not ad-hoc `useEffect`. Put `queryOptions` builders and `useQuery`/`useMutation` hooks in the feature's `api.ts` (for example `src/features/products/api.ts`), use stable query keys such as `["products", params]`, and invalidate or remove the affected keys on mutation success.
- Call the API through `api` from `src/lib/api.ts` (axios, `withCredentials`, unwraps `{ success, message, body }`, throws `Error(message)`). Never call `axios` directly from components.
- Forms use `react-hook-form` + `zodResolver` with client schemas in `src/lib/validations.ts` (prefer `z.strictObject`). Keep those schemas and `src/types.d.ts` in sync with the server's `src/libs/validations.ts` and response types; do not redeclare ad-hoc request/response shapes in components.
- Build UI from `src/components/ui/` primitives (`button`, `button-link`, `dialog`/`modal`, `data-table`, `formbox`, `select`, etc.) before adding new ones, and merge classes with `cn` from `@/lib/utils`. Follow `DESIGN.md` tokens and Tailwind mobile-first breakpoints, with 44px touch targets and visible focus states.
- Keep shareable UI state (search, filters, pagination, tabs) in the URL via `useSearchParams`. Use `useLocation` for path checks, `<Link>`/`<NavLink>` for internal navigation, and `useNavigate` only for imperative, event-driven navigation.
- Use `formatKobo`, `formatNaira`, and `formatDate` from `@/lib/utils` instead of inline `Intl` formatting. Render skeletons for loading, handle empty/error states explicitly, and surface user-facing errors with `sonner` toasts.
- Verify client changes with `yarn lint` and `yarn build` (which runs `tsc -b && vite build`) in `client/`.

## Agent workflow

Functional agents live in `.opencode/agents/`; specs and shared memory live in
`.agents/`. The primary agent is a thin orchestrator: it holds the request, the
plan, and the verdicts — not dumps of source files and diffs.

```
request → research (if unknowns) → plan → HUMAN GATE → build → review
                                     ↑                          │
                                     └──── CHANGES (max 3) ←────┘
                                                          PASS → human merge
```

| Agent | Mode | Write access | Call it when | Returns |
| --- | --- | --- | --- | --- |
| `researcher` | subagent | none (read-only) | code/library/API is unfamiliar, or a bug's cause is unclear | research brief with `path:line` and URLs |
| `planner` | subagent | `tasks/**`, `.agents/**` only | any task with 3+ steps or an architectural choice | build packet: goal, non-goals, acceptance criteria, files, approach, test plan, risks, open questions |
| `builder` | primary or subagent | source + shell | a plan is approved | code + handoff: changed files, criteria→evidence, real verification output, deviations |
| `designer` | primary or subagent | source + shell | UI/UX direction is needed, a screen or flow needs designing or redesigning, or a design needs critique | design direction, flow/spec, implemented UI, verification evidence |
| `reviewer` | subagent | none (read-only) | after every builder round, before "done" | severity-ranked findings (`Critical`/`Required`/`Nit`) + `PASS` / `CHANGES` / `BLOCK` |

- One responsibility per subagent; pass only the context it needs.
- The reviewer never reviews its own implementation; the builder never approves
  its own work.
- Skip subagents for trivial single-file edits — the overhead outweighs the
  benefit.
- On `CHANGES`, resume the same builder with the findings; cap at 3 rounds, then
  escalate to the product owner.
- `researcher`, `planner`, and `reviewer` have `shell` set to `ask`, so
  read-only commands such as `git log`, `git diff`, and `yarn why` work after
  approval.
- Read `.agents/memory/index.md` at session start. Record durable decisions in
  `.agents/memory/decisions.md` and corrections in
  `.agents/memory/lessons.md`.

## Workflow Orchestration
### 1. Plan Mode Default

- Enter plan mode for ANY non-trivial task (3+ steps or architectural decisions)
- If something goes sideways, STOP and re-plan immediately - don't keep pushing
- Use plan mode for verification steps, not just building
- Write detailed specs upfront to reduce ambiquity
- Delegate planning to the `planner` subagent when the task is large or spans
  `server/` and `client/`

### 2. Subagent Strategy

- Use subagents liberally to keep the main context window clean
- Offload research, exploration, and parallel analysis to `researcher`
- For complex problems, throw more compute at it via subagents; one task per
  subagent for focused execution
- Never run two builders against the same files
- Review lessons at session start, and check `Progress.md` for current scope

### 3. Self-Improvement Loop

- After ANY correction from the user: append the pattern to
  `.agents/memory/lessons.md` (create it if missing)
- Write rules for yourself that prevent the same mistake
- Ruthlessly iterate on these lessons until mistake rate drops
- Review lessons at session start for relevant project

### 4. Verification Before Done

- Never mark a task complete without proving it works
- Diff behavior between main and your changes when relevant
- Ask yourself: "Would a staff engineer approve this?"
- Run tests, check logs, demonstrate correctness

### 5. Demand Elegance (Balanced)

- For non-trivial changes: pause and ask "is there a more elegant way?"
- If a fix feels hacky: "Knowing everything I know now, implement the elegant solution" Skip this for simple, obvious fixes - don't over-engineer
- Challenge your own work before presenting it

### 6. Autonomous Bug Fixing

- When given a bug report: just fix it. Don't ask for hand-holding
- Point at logs, errors, failing tests - then resolve them
- Zero context switching required from the user
- Go fix failing CI tests without being told how

## Task Management

1. **Plan First**: Write the plan to `tasks/todo.md` with checkable items. Create the file if it does not exist.
2. **Verify Plan**: Check in before starting implementation
3. **Track Progress**: Mark items complete as you go
4. **Explain Changes**: High-level summary at each step
5. **Document Results**: Add a review section to `tasks/todo.md`
6. **Capture Lessons**: Append corrections to `.agents/memory/lessons.md`; record durable choices in `.agents/memory/decisions.md`

## Core Principles

- **Simplicity First**: Make every change as simple as possible. Impact minimal code.
- **Laziness**: Find root causes. No temporary fixes. Senior developer standards.
- **Minimal Impact**: Changes should only touch what's necessary. Avoid introducing bugs.

## Runtime and validation

- Package manager is Yarn 4 (Berry, pinned via `packageManager: yarn@4.18.0` in `server/package.json` and `client/package.json`; enable with `corepack enable`). `server/` and `client/` are independent packages with their own `yarn.lock` and `.yarnrc.yml` (`nodeLinker: node-modules`, `enableScripts: false`). Dependency install scripts run only for packages allow-listed in `dependenciesMeta.*.built` in `package.json` (currently `bcrypt` and `esbuild` in `server/`). Pass script flags directly (`yarn test --test-concurrency=4`, `yarn admin:grant --email ...`), without npm's `--` separator.
- Run the server from `server/` (`cd server && yarn dev`) so dotenv loads `server/.env`. The default port is `3800`; `PORT` overrides it.
- Required environment variables in `src/config/keys.ts`: `MONGO_URI`, `NODE_ENV`, `DB_NAME`, `INVOICE_TOKEN_SECRET`, `BETTER_AUTH_SECRET`, `CRON_SECRET`, `BREVO_API_KEY`, `CLIENT_URL`, `PAYSTACK_SECRET_KEY`, `PAYSTACK_PLAN_MONTHLY`, `PAYSTACK_PLAN_SIX_MONTHS`, and `PAYSTACK_PLAN_ANNUAL`. `BETTER_AUTH_URL`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `EMAIL_OWNER`, `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`, `PUBLIC_API_URL`, and `CLOUDINARY_*` are optional according to that file. Keep real values out of source control.
- Auth runs on Better Auth (`server/src/config/auth.ts`, handler at `/api/auth`): the session cookie is `ownashop.session_token`, HTTP-only and same-site lax, secure in production, 24 hours with hourly refresh. `member` rows hold tenant roles; `Tenant` remains the business profile.
- There is no server build script. `yarn test` runs the focused server unit tests (subscription, product, product-list, product-variants, stock-transfer, upload, payment-initialization, trial, password); broader automated coverage is still thin. The server TypeScript check is `yarn typecheck` (`tsc --noEmit -p src/tsconfig.json`). CI in `.github/workflows/ci.yml` runs that check plus tests, client lint, and client build. Both jobs install with `yarn install --immutable`; Yarn 4 skips dependency install scripts unless allow-listed via `dependenciesMeta.*.built` (only `bcrypt` and `esbuild` in `server/`), so those two build during install.

## Security and privacy

- Passwords use bcrypt cost 12 (`src/libs/password.ts`); older hashes are rehashed on successful login.
- Rate-limit counters live in Upstash Redis when `UPSTASH_REDIS_REST_URL`/`UPSTASH_REDIS_REST_TOKEN` are set (one Lua round trip, native TTL), with the MongoDB `ratelimits` collection as the fallback, so limits are shared across instances either way.
- `DELETE /v1/auth/account` requires the password plus `confirmation: "DELETE"`; owners must remove active team members first. `GET /v1/auth/account/export` returns the account and business records.
- `PRIVACY.md` is the retention statement. The email cron also deletes unverified accounts after 30 days, expired invitations, and failed email records older than 30 days.
- Registration, resend-OTP, verification, and login-lockout responses are intentionally generic; do not add account-existence detail to them.

## Caching

`src/libs/cache.ts` provides an Upstash Redis cache client and helpers, and `src/middlewares/cache.middleware.ts` exports `cacheMiddleware(ttl[, { listNamespace }])`.

Currently cached (60s, generation-invalidated):

- `GET /v1/stores` - namespace `stores`, bumped by store create/update/delete/archive/restore/set-default.
- `GET /v1/products` - namespace `products`, bumped by product create/update/archive/restore, transfer dispatch/receive, stock adjustments/counts, and invoice issue/void.

Rules:

- Only `GET` responses with status `< 400` are cached; responses carry `x-cache: HIT|MISS`.
- Key = `ownashop:v1:<baseUrl><path>[:<sorted-query>]:t:<tenantId>:<role>[:v<generation>]`. **The tenant scope is mandatory** - mount `cacheMiddleware` after `requireTenant` so one trader can never receive another's cached response.
- TTL is in seconds (`cacheMiddleware` defaults to 60s, `setCache` to 1 hour).
- Use `{ listNamespace }` for parameterized lists and call `bumpListGeneration(ns)` on every write path so the whole family invalidates. Generation keys are `ownashop:v1:gen:<ns>` (30-day TTL, 10s in-process cache).
- For exact detail keys, call `deleteCache(generateCacheKey(req))` on writes. `flushCache()` deletes only the `ownashop:v1:` keys (SCAN + DEL), never the whole Redis database.
- Do not cache money or personal detail endpoints (`/v1/customers`, `/v1/invoices`, `/v1/auth/*`) until their cross-collection invalidation is designed; short TTLs are not a substitute for correctness.
- `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` are optional; caching is skipped when they are absent (and rate limits fall back to MongoDB). Errors are logged as warnings and requests proceed uncached.

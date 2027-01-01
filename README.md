# Ownashop

Ownashop is a business platform for wholesale traders: inventory, stock transfers
between shops and warehouses, customers, invoicing and subscriptions in one
place. The API is an Express 5 service on MongoDB; the client is a React
Router + Vite single-page app.

## Deployment

Render (API) + Vercel (client) + Atlas step-by-step: see [DEPLOY.md](./DEPLOY.md).

## Repository layout

| Path | What it is |
| --- | --- |
| `server/` | TypeScript API (Express 5, Mongoose, cookie sessions, queued email, Paystack subscriptions) |
| `client/` | React SPA (React Router data mode, Vite, Tailwind CSS v4, shadcn/Base UI, TanStack Query) |
| `.github/workflows/ci.yml` | CI: server typecheck + tests, client lint + build |
| `AGENTS.md` | Working agreements for AI agents in this repo |
| `.agents/`, `.opencode/` | Agent memory, skills and agent definitions |
| `tasks/` | Working notes, plans and checklists |
| `DESIGN.md` | Design tokens and UI guidelines |
| `LICENSE`, `SECURITY.md`, `CONTRIBUTING.md` | Ownership, private vulnerability reporting, and how to contribute |
| `Progress.md` | Running implementation notes |
| `PRD.md` | Product requirements |
| `PRIVACY.md` | Data retention statement |

## Requirements

- Node.js 22 (CI uses 22)
- Yarn 4 (Berry) via Corepack (`corepack enable`; the version is pinned by
  `packageManager` in `server/package.json` and `client/package.json`)
- A MongoDB database (Atlas or local)
- Optional integrations: Cloudinary (product images), Brevo (email), Paystack
  (subscriptions and invoice payments), Upstash Redis (shared rate limits and
  response cache)

## Getting started

### API

```sh
corepack enable        # once per machine
cd server
cp .env.example .env   # fill in MONGO_URI, DB_NAME, INVOICE_TOKEN_SECRET, CRON_SECRET, ...
yarn install
yarn dev               # http://localhost:3800
```

### Client

```sh
cd client
yarn install
yarn dev               # http://localhost:3900 (proxies /api to :3800)
```

Set `CLIENT_URL=http://localhost:3900` in `server/.env` so cookies and email
links point at the dev client.

## Environment variables

`server/.env.example` documents every variable. Required by
`server/src/config/keys.ts`: `MONGO_URI`, `NODE_ENV`, `DB_NAME`,
`INVOICE_TOKEN_SECRET`, `BETTER_AUTH_SECRET`, `CRON_SECRET`, `BREVO_API_KEY`,
`CLIENT_URL`, `PAYSTACK_SECRET_KEY`, `PAYSTACK_PLAN_MONTHLY`,
`PAYSTACK_PLAN_SIX_MONTHS` and `PAYSTACK_PLAN_ANNUAL`. `BETTER_AUTH_URL`,
`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `EMAIL_OWNER`, `UPSTASH_REDIS_*`,
`PUBLIC_API_URL` and `CLOUDINARY_*` are optional. Never commit real environment
files.

## Scripts

Server (`server/`):

| Script | Purpose |
| --- | --- |
| `yarn dev` | Start with nodemon + tsx |
| `yarn typecheck` | `tsc --noEmit` |
| `yarn test` | Unit tests plus the integration suite (needs `TEST_MONGO_URI`) |
| `yarn qstash` | Local QStash dev server for workflows |
| `yarn migrate:stock-conditions` | Backfill `condition` on legacy stock rows |
| `yarn migrate:product-images` | Rebuild optimized Cloudinary URLs |
| `yarn migrate:carried-balances` | Consolidate legacy carried-balance invoices |
| `yarn migrate:normalize-emails` | Lowercase stored email addresses |
| `yarn migrate:member-store-scope` | Pin team/invite rows to their locations |
| `yarn reindex:vectors` | Rebuild the AI catalogue index (`--dry-run`, `--tenant=`, `--reset`) |
| `yarn clean:test-dbs` | Drop leftover `ownashop_test_*` databases from failed runs |

Client (`client/`):

| Script | Purpose |
| --- | --- |
| `yarn dev` | Vite dev server on port 3900 |
| `yarn build` | Typecheck (`tsc -b`) and production build |
| `yarn lint` | ESLint |

## Testing and CI

CI runs on every push to `main`/`staging`/`master` and every pull request:

- **Server:** `yarn install --immutable` (Yarn 4 runs build scripts only for
  packages allow-listed via `dependenciesMeta.built`: `bcrypt` and `esbuild`),
  typecheck, `yarn test` against a MongoDB replica set.
- **Client:** `yarn install --immutable`, lint, unit tests, build.
- **E2E:** the API and client smoke suite (Playwright) against a seeded database.

Both jobs use a read-only token, SHA-pinned actions and cancel superseded runs.
Dependabot keeps Yarn dependencies and action pins up to date.

## Conventions

- Server code is TypeScript ESM with `.js` extensions on relative imports.
- Forms use `react-hook-form` + Zod; UI composes the shadcn/Base UI primitives
  in `client/src/components/ui/`.
- See `AGENTS.md` and `DESIGN.md` before making larger changes.

## Security

Do not open a public issue for a vulnerability. See [SECURITY.md](./SECURITY.md)
for private reporting and scope.

## License

Proprietary - Copyright (c) 2026 Ownashop, all rights reserved. See
[LICENSE](./LICENSE). No permission to reuse the code or the brand is granted.

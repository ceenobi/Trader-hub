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
- npm
- A MongoDB database (Atlas or local)
- Optional integrations: Cloudinary (product images), Brevo (email), Paystack
  (subscriptions and invoice payments), Upstash Redis (shared rate limits and
  response cache)

## Getting started

### API

```sh
cd server
cp .env.example .env   # fill in MONGO_URI, DB_NAME, INVOICE_TOKEN_SECRET, CRON_SECRET, ...
npm install
npm run dev            # http://localhost:3800
```

### Client

```sh
cd client
npm install
npm run dev            # http://localhost:3900 (proxies /api to :3800)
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
| `npm run dev` | Start with nodemon + tsx |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Unit tests plus the integration suite (needs `TEST_MONGO_URI`) |
| `npm run qstash` | Local QStash dev server for workflows |
| `npm run migrate:stock-conditions` | Backfill `condition` on legacy stock rows |
| `npm run migrate:product-images` | Rebuild optimized Cloudinary URLs |
| `npm run migrate:carried-balances` | Consolidate legacy carried-balance invoices |
| `npm run migrate:normalize-emails` | Lowercase stored email addresses |
| `npm run migrate:member-store-scope` | Pin team/invite rows to their locations |
| `npm run reindex:vectors` | Rebuild the AI catalogue index (`--dry-run`, `--tenant=`, `--reset`) |
| `npm run clean:test-dbs` | Drop leftover `ownashop_test_*` databases from failed runs |

Client (`client/`):

| Script | Purpose |
| --- | --- |
| `npm run dev` | Vite dev server on port 3900 |
| `npm run build` | Typecheck (`tsc -b`) and production build |
| `npm run lint` | ESLint |

## Testing and CI

CI runs on every push to `main`/`staging`/`master` and every pull request:

- **Server:** `npm ci --ignore-scripts`, rebuild only allow-listed native
  packages (`bcrypt`, `esbuild`), typecheck, `npm test` against a MongoDB
  replica set.
- **Client:** `npm ci --ignore-scripts`, lint, unit tests, build.
- **E2E:** the API and client smoke suite (Playwright) against a seeded database.

Both jobs use a read-only token, SHA-pinned actions and cancel superseded runs.
Dependabot keeps npm dependencies and action pins up to date.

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

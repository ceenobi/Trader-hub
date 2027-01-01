# Contributing

Short version: branch from `staging`, keep the change small, prove it works,
open a pull request into `staging`. After staging is verified, `staging` is
merged into `main` to deploy production.

## Setup

```sh
corepack enable        # once per machine; uses the version pinned in package.json

# API
cd server
cp .env.example .env   # fill in the required values
yarn install
yarn dev               # http://localhost:3800

# Client (second terminal)
cd client
yarn install
yarn dev               # http://localhost:3900, proxies /api to :3800
```

## Before opening a pull request

- `server`: `yarn typecheck` and `yarn test` (integration tests need
  `TEST_MONGO_URI`).
- `client`: `yarn lint`, `yarn test` and `yarn build`.
- New behaviour needs a test; a bug fix needs a test that failed before it.
- No secrets, tokens or real customer data in code, tests, logs or screenshots.
- Update the docs when behaviour changes: `Guide.md`, `PRIVACY.md`, or the
  notes in `tasks/`.

## Commits and pull requests

- Imperative subject under ~72 characters, e.g.
  `feat(ai): add order capture`.
- The PR template asks what changed, how it was tested, and the rollback.
- `main` is protected: pull requests only, CI green, linear history. Squash
  feature PRs into `staging`, and squash promotion PRs from `staging` into
  `main` (merge commits are rejected on `main`). Immediately after every
  promotion or hotfix on `main`, merge `main` back into `staging` so the
  branches stay in sync and the next promotion PR has no unrelated conflicts.

## Security

Report vulnerabilities privately as described in [SECURITY.md](./SECURITY.md),
never in an issue.

## Code conventions

See [AGENTS.md](./AGENTS.md) for the server patterns (ESM `.js` imports, thin
controllers, Zod validation, location scope) and [DESIGN.md](./DESIGN.md) for
the client tokens and components.

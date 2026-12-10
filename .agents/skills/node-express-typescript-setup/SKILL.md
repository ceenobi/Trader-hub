---
name: node-express-typescript-setup
description: Set up or troubleshoot a Node.js Express 5 server with TypeScript, including project structure, ESM configuration, scripts, environment configuration, middleware, and startup checks.
metadata:
  version: "1.0.0"
---

# Node.js Express + TypeScript Setup

Use this skill when the user wants to create, kickstart, or get an Express server running in a Node.js TypeScript project. Aim for a minimal working server first, then add only the infrastructure the user needs.

## Start by inspecting the project

Before editing:

1. Check the package manager and existing `package.json`, lockfile, Node version/engine, TypeScript config, entrypoints, and `.gitignore`.
2. Identify whether the project uses ESM (`"type": "module"`) or CommonJS; preserve the existing module system rather than mixing conventions.
3. Check whether an Express app, server bootstrap, route files, environment configuration, and error middleware already exist. Extend them instead of creating duplicates.
4. Do not read `.env` or other secret-bearing files. Use `.env.example` to understand required configuration.
5. For library-specific questions or version-sensitive setup, check the current Express and Node documentation before choosing APIs or runtime behavior.

## Minimal setup

For a new project, use the user's package manager. With npm:

```powershell
npm init -y
npm install express
npm install --save-dev typescript @types/node @types/express tsx
```

Use `tsx watch` for a simple development loop. Avoid adding both `nodemon` and a watcher that already restarts the process unless the project has a reason to do so. Add database, sessions, logging, security, validation, and testing dependencies only when required by the requested application.

For a new ESM project, set `"type": "module"` and use a root-level `tsconfig.json`:

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "rootDir": "src",
    "outDir": "dist",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "forceConsistentCasingInFileNames": true,
    "types": ["node"]
  },
  "include": ["src/**/*.ts"],
  "exclude": ["node_modules", "dist"]
}
```

With NodeNext ESM, write `.js` extensions in relative TypeScript imports (for example, `import app from "./app.js"`). Keep the `tsconfig.json` at the project root unless the existing build explicitly requires otherwise. Install `@types/node`; do not rely on ambient Node types appearing automatically.

Add scripts to `package.json`:

```json
{
  "scripts": {
    "dev": "tsx watch src/index.ts",
    "build": "tsc",
    "start": "node dist/index.js",
    "typecheck": "tsc --noEmit"
  }
}
```

Ensure `package.json` has the selected module type and that TypeScript's `rootDir`/`outDir` agree with the source and build scripts. Do not leave placeholder test/build commands that look usable but fail or do nothing.

## Small, maintainable starter structure

Start with only the files needed to serve a request:

```text
.
├── package.json
├── tsconfig.json
├── .gitignore
├── .env.example          # only when configuration is needed
└── src/
    ├── app.ts            # configure Express and middleware
    ├── index.ts          # start listening
    ├── routes/
    │   └── health.routes.ts
    └── middlewares/
        ├── not-found.middleware.ts
        └── error.middleware.ts
```

`src/app.ts` should construct and export the Express application. Register body parsing and application middleware before routes, then the not-found handler and the error handler last. Keep `src/index.ts` responsible for validating startup configuration and opening the listener. This separation makes the app easier to test and avoids listening as an import side effect.

A minimal health route can be mounted at `/health`:

```ts
import { Router } from "express";

const router = Router();

router.get("/", (_req, res) => {
  res.status(200).json({ status: "ok" });
});

export default router;
```

Mount it in `app.ts` with `app.use("/health", healthRoutes)`. Add JSON parsing (`express.json()`) before routes that consume JSON request bodies.

The final error handler must have four parameters so Express recognizes it. Express 5 forwards rejected promises from async route handlers to error middleware; avoid wrapping every handler in a custom promise catcher unless the project needs compatibility with Express 4 or has an established helper. If response headers were already sent, delegate with `next(err)` rather than trying to send another response.

## Configuration and process startup

- Parse and validate `PORT` at startup; choose a sensible default and reject invalid port values instead of silently passing `NaN` to `listen`.
- If environment variables are needed, add an `.env.example` containing names and safe placeholders, load configuration before using it, and ensure `.env` is ignored by git. Never put real credentials in source, examples, or logs.
- Keep database connection code in an optional `src/config/database.ts`; connect before listening when requests require the database. Do not make a database a prerequisite for a plain Express starter.
- Add graceful shutdown and structured logging when the app needs them. On shutdown, stop accepting new requests and close resources that were actually initialized.

## Verify the exact outcome

Run the available scripts and address failures rather than assuming the scaffold works:

```powershell
npm run typecheck
npm run build
npm run dev
```

Request `/health` and confirm it returns HTTP 200 and JSON. On Windows PowerShell, an alternate port can be set for a single invocation with `$env:PORT=3800; npm run dev`. Confirm that the production entrypoint resolves to the emitted `dist/index.js`, and that no `dist` output is accidentally included in source inputs.

If a command fails because a script or dependency is absent, update the smallest necessary project configuration and the lockfile with the existing package manager, then rerun the check. Report commands that were not run and distinguish a successful typecheck from merely starting the dev server.

## Project-specific references

When working in this workspace, use these files as examples of the current server rather than copying them blindly:

- [`server/package.json`](../../../server/package.json) — ESM package with `tsx` and `nodemon`; currently has a development script but no real build or typecheck script.
- [`server/src/tsconfig.json`](../../../server/src/tsconfig.json) — existing compiler options, but it is nested under `src`; for a new standard setup prefer a root-level config and verify `include`/`rootDir` against the actual source tree.
- [`server/src/index.ts`](../../../server/src/index.ts) — current process entrypoint, listener, database startup, and shutdown behavior.
- [`server/src/app.ts`](../../../server/src/app.ts) — current middleware and route registration order.
- [`server/.env.example`](../../../server/.env.example) and [`server/src/config/keys.ts`](../../../server/src/config/keys.ts) — environment-variable example and validation pattern; never inspect `server/.env`.
- [`server/src/routes/auth.routes.ts`](../../../server/src/routes/auth.routes.ts) — route registration pattern.
- [`server/src/middlewares/error.middleware.ts`](../../../server/src/middlewares/error.middleware.ts) — current logging and HTTP error handling.
- [`server/src/config/database.ts`](../../../server/src/config/database.ts) — optional Mongoose connection and shutdown pattern.
- [`server/src/config/logger.ts`](../../../server/src/config/logger.ts) — existing Pino logger.

The current server uses port `3800` by default, ESM `.js` import specifiers, Express 5, and a database-dependent startup. Preserve those choices when modifying this server unless the user asks for a change; use simpler defaults for a new, database-free starter.

## Official references

- [Express 5.x starter guide](https://expressjs.com/en/5x/starter/installing.html)
- [Express 5.x error handling](https://expressjs.com/en/5x/guide/error-handling.html)
- [Node.js TypeScript documentation](https://nodejs.org/api/typescript.html)

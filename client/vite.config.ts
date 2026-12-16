import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import tailwindcss from "@tailwindcss/vite";
import { sentryVitePlugin } from "@sentry/bundler-plugins/vite";
import path from "path";

// The release must match between `Sentry.init({ release })` and the uploaded
// source maps, so both read this one value. Vercel and GitHub provide the
// commit; local builds fall back to "development".
const release =
  process.env.SENTRY_RELEASE ??
  process.env.VERCEL_GIT_COMMIT_SHA ??
  process.env.GITHUB_SHA ??
  "development";

// Vercel sets VERCEL_ENV to production | preview | development. Without it
// (a local build) the build is treated as development.
const environment =
  process.env.VITE_SENTRY_ENVIRONMENT ??
  process.env.VERCEL_ENV ??
  "development";

// Uploading needs a token, which CI and local builds do not have. Without it
// the plugin turns itself off and the build still succeeds.
const uploadSourceMaps = Boolean(process.env.SENTRY_AUTH_TOKEN);

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    sentryVitePlugin({
      org: "cobi-mbachu",
      project: "react-ownashop",
      authToken: process.env.SENTRY_AUTH_TOKEN,
      release: { name: release },
      disable: !uploadSourceMaps,
      telemetry: false,
    }),
  ],
  define: {
    "import.meta.env.VITE_SENTRY_RELEASE": JSON.stringify(release),
    "import.meta.env.VITE_SENTRY_ENVIRONMENT": JSON.stringify(environment),
  },
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src"),
    },
  },
  server: {
    host: '0.0.0.0',
    port: 3900,
    open: true,
    allowedHosts: ['localhost', '0.0.0.0'],
    proxy: {
      // Better Auth lives at /api/auth on the API, so keep the /api prefix.
      '/api/auth': {
        target: process.env.API_PROXY_TARGET || 'http://localhost:3800',
        changeOrigin: true,
      },
      '/api': {
        // Point at staging (API_PROXY_TARGET) to test against real data.
        target: process.env.API_PROXY_TARGET || 'http://localhost:3800',
        changeOrigin: true,
        secure: false,
        rewrite: (path) =>
          path.startsWith('/api/auth') ? path : path.replace(/^\/api/, ''),
      },
    },
  },
  build: {
    rolldownOptions: {
      output: {
        // Keep the framework in its own long-lived chunk so an app deploy
        // doesn't invalidate React/Router/Query for returning visitors.
        codeSplitting: {
          groups: [
            {
              name: "react",
              test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/,
              priority: 3,
            },
            {
              name: "router",
              test: /node_modules[\\/]react-router/,
              priority: 2,
            },
            {
              name: "query",
              test: /node_modules[\\/]@tanstack/,
              priority: 1,
            },
          ],
        },
      },
    },
  },
});

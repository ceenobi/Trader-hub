import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import tailwindcss from "@tailwindcss/vite";
import path from "path";

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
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

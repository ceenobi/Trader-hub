import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src"),
    },
  },
  test: {
    // Pure logic only for now; component tests can switch to jsdom per file.
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
});

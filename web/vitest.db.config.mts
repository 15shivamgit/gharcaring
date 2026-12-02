import { defineConfig } from "vitest/config";
import path from "node:path";
import { existsSync } from "node:fs";

// Database integration tests (`pnpm test:db`): need MySQL running (`pnpm db:up`) and migrated.
if (!process.env.DATABASE_URL && existsSync(".env.local")) process.loadEnvFile(".env.local");

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname),
      // `server-only` throws outside a React Server environment; tests are server-side code.
      "server-only": path.resolve(import.meta.dirname, "tests/db/server-only-stub.ts"),
    },
  },
  test: {
    environment: "node",
    include: ["tests/db/**/*.test.ts"],
    fileParallelism: false,
    testTimeout: 20_000,
  },
});

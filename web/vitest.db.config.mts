import { defineConfig } from "vitest/config";
import path from "node:path";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";

// Database integration tests (`pnpm test:db`): need MySQL running (`pnpm db:up`) and migrated.
if (!process.env.DATABASE_URL && existsSync(".env.local")) process.loadEnvFile(".env.local");
// Auth defaults for tests: fixed test OTP, no SMS (lib/auth/test-otp.ts).
process.env.AUTH_TEST_OTP ??= "123456";
process.env.BETTER_AUTH_URL ??= "http://localhost:3000";
process.env.BETTER_AUTH_SECRET ??= "test-secret-not-for-production-0123456789";
// Uploaded files go to a throwaway folder, never the dev uploads.
process.env.UPLOADS_DIR = mkdtempSync(path.join(tmpdir(), "gharcare-uploads-"));
// Push is off (no VAPID keys): no test POSTs to a real push service. Push tests pass their own keys.
process.env.VAPID_PUBLIC_KEY = "";
// SMS is off (no MSG91 key): no test calls MSG91. SMS tests set their own key, ids and a fake fetch.
process.env.MSG91_AUTH_KEY = "";
// E-mail is off (no Resend key): sign-in codes go to test addresses only (P8-T16).
process.env.RESEND_API_KEY = "";
process.env.AUTH_TEST_EMAILS = "";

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

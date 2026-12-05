import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "node:path";

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: { "@": path.resolve(import.meta.dirname) },
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./tests/setup.ts"],
    include: ["**/*.test.{ts,tsx}"],
    exclude: ["node_modules", ".next", "tests/e2e/**", "tests/db/**"],
    // `pnpm test:coverage`: rules that must stay fully tested (07 §3–§4: the live-location sender
    // P5-T02, the ETA maths P5-T05).
    coverage: {
      provider: "v8",
      include: ["lib/tracking/sender.ts", "lib/tracking/eta.ts"],
      thresholds: { branches: 100, functions: 100, lines: 100, statements: 100 },
    },
  },
});

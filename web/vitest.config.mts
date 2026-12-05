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
    // `pnpm test:coverage`: code that must stay fully tested (07 §3–§5, §9: the live-location sender
    // P5-T02, the partner app's journey card P5-T03, the ETA maths P5-T05, the customer's live card
    // P5-T06, the GPS simulator P5-T08) and the push subscription check (the SSRF guard, P6-T01).
    coverage: {
      provider: "v8",
      include: [
        "lib/tracking/sender.ts",
        "lib/tracking/eta.ts",
        "lib/tracking/post.ts",
        "lib/tracking/replay.ts",
        "lib/tracking/receiver.ts",
        "lib/hooks/use-now.ts",
        "components/booking/journey-live.tsx",
        "components/dev/gps-simulator.tsx",
        "components/partner/journey-tracker.tsx",
        "lib/hooks/use-wake-lock.ts",
        "lib/partner/journey-state.ts",
        "lib/validation/push.ts",
      ],
      thresholds: { branches: 100, functions: 100, lines: 100, statements: 100 },
    },
  },
});

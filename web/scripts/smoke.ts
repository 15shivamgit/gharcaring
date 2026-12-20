/**
 * `pnpm smoke https://<domain>` (P8-T10, guides/07 §5): read-only checks of a deployed site — pages,
 * health, security headers, locked cron / webhook routes, robots, sitemap, asset links, PWA files.
 * With HEALTH_CHECK_KEY in the environment it also reads Integrations health. Writes nothing.
 * Exit 1 when a check fails (skipped ones don't count).
 */
import { runSmoke, smokePassed } from "@/lib/ops/smoke";

const base = process.argv[2] ?? "";
if (!base || !/^https?:\/\//.test(base)) {
  console.error("Usage: pnpm smoke https://<domain>   (HEALTH_CHECK_KEY=… to include Integrations health)");
  process.exit(2);
}
async function main() {
  const results = await runSmoke(base, { fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(20_000) }), healthKey: process.env.HEALTH_CHECK_KEY ?? "" });
  for (const r of results) console.log(`${r.ok === true ? "✓" : r.ok === false ? "✗" : "–"} ${r.name}${r.detail ? `  (${r.detail})` : ""}`);
  const failed = results.filter((r) => r.ok === false).length;
  console.log(failed ? `\n${failed} check(s) failed.` : "\nAll automatic checks passed. Now the manual ones in guides/07 §5.");
  process.exit(smokePassed(results) ? 0 : 1);
}

void main();

import { connection } from "next/server";
import { databaseState } from "@/lib/monitoring/health";

/**
 * Uptime check (guides/07 §6, P8-T08): 200 when the app answers and the database does too, 503
 * when the database is down or slow (> 2 s) — the uptime monitor alerts the ops phone. No details
 * beyond up / down. Always rendered at request time, never cached.
 */
export async function GET() {
  await connection();
  const db = await databaseState();
  const ok = db !== "down";
  return Response.json(
    { ok, service: "gharcare-web", version: process.env.APP_VERSION ?? "dev", time: new Date().toISOString(), db },
    { status: ok ? 200 : 503, headers: { "Cache-Control": "no-store" } },
  );
}

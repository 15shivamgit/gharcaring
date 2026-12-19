import { connection } from "next/server";
import { readIntegrationsHealth } from "@/lib/data/admin-health";
import { checkHealthKey, databaseState } from "@/lib/monitoring/health";

/**
 * The uptime monitor's deeper check (P8-T08): 200 when nothing on Integrations health is red, else
 * 503 with only the count — so a cron that stopped running, stuck SMS or a full database alert the
 * ops phone even when the `ops-watch` cron itself can't run. Needs `?key=` (HEALTH_CHECK_KEY);
 * without the key set up it answers 404.
 */
export async function GET(request: Request) {
  await connection();
  const auth = checkHealthKey(new URL(request.url).searchParams.get("key"));
  if (auth !== "ok") return reply({ error: auth === "off" ? "NOT_FOUND" : "UNAUTHENTICATED" }, auth === "off" ? 404 : 401);
  if ((await databaseState()) !== "up") return reply({ ok: false, red: null, db: "down" }, 503);
  const { red } = await readIntegrationsHealth();
  return reply({ ok: red === 0, red }, red === 0 ? 200 : 503);
}

function reply(body: unknown, status: number) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

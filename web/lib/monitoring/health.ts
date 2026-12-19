import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";
import { sql } from "drizzle-orm";
import { getDb } from "@/lib/db/client";

/*
 * /api/health (P0-T10, P8-T08): the uptime monitor's check. "off" without DATABASE_URL (builds,
 * CI); "down" when `SELECT 1` fails or takes over the timeout — the monitor then sees a 503.
 */

export const DB_TIMEOUT_MS = 2_000;

export async function databaseState({ timeoutMs = DB_TIMEOUT_MS, ping }: { timeoutMs?: number; ping?: () => Promise<unknown> } = {}): Promise<"up" | "down" | "off"> {
  const db = getDb();
  if (!db) return "off";
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<"down">((resolve) => {
    timer = setTimeout(() => resolve("down"), timeoutMs);
  });
  const query = (ping ?? (() => db.execute(sql`SELECT 1`)))().then(
    () => "up" as const,
    (error: unknown) => {
      console.error("[health] database check failed", error instanceof Error ? error.message : error);
      return "down" as const;
    },
  );
  const state = await Promise.race([query, timeout]);
  clearTimeout(timer);
  return state;
}

/**
 * /api/health/checks: the uptime monitor's second URL carries `?key=` = HEALTH_CHECK_KEY (≥ 24
 * characters, its own secret — never CRON_SECRET, as the URL sits in a third-party monitor).
 * "off" when the key isn't set up on this server.
 */
export function checkHealthKey(key: string | null, secret: string | undefined = process.env.HEALTH_CHECK_KEY): "ok" | "denied" | "off" {
  if (!secret || secret.length < 24) return "off";
  if (!key) return "denied";
  const a = createHash("sha256").update(key).digest();
  const b = createHash("sha256").update(secret).digest();
  return timingSafeEqual(a, b) ? "ok" : "denied";
}

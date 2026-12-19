import mysql from "mysql2/promise";
import { getDatabaseUrl } from "@/lib/db/env";
import type { RedirectStore } from "./runtime";

/*
 * The proxy's own small pool for the redirects table (AC-T21): plain SQL, so the proxy bundle
 * doesn't pull in Drizzle or the schema. Null without DATABASE_URL (builds, CI without a database).
 */

const g = globalThis as unknown as { gharcareRedirectPool?: mysql.Pool };

function pool(url: string): mysql.Pool {
  g.gharcareRedirectPool ??= mysql.createPool({ uri: url, connectionLimit: 2, waitForConnections: true, timezone: "Z", enableKeepAlive: true });
  return g.gharcareRedirectPool;
}

export function mysqlRedirectStore(): RedirectStore | null {
  const url = getDatabaseUrl();
  if (!url) return null;
  return {
    async load() {
      const [rows] = await pool(url).query<mysql.RowDataPacket[]>("SELECT from_path AS `from`, to_path AS `to`, status FROM redirects");
      return rows.map((r) => ({ from: String(r.from), to: String(r.to), status: Number(r.status) }));
    },
    async flush(hits) {
      const db = pool(url);
      for (const hit of hits) {
        await db.execute("UPDATE redirects SET hits = hits + ?, last_hit_at = ? WHERE from_path = ?", [hit.hits, hit.lastHitAt, hit.from]);
      }
    },
  };
}

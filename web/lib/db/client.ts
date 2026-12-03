import "server-only";
import mysql from "mysql2/promise";
import { drizzle, type MySql2Database } from "drizzle-orm/mysql2";
import * as schema from "./schema";
import { getDatabaseUrl } from "./env";

export type Db = MySql2Database<typeof schema>;
/** The `tx` handle inside `db.transaction(async (tx) => …)`. */
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

// One pool per server process. Kept on globalThis so dev hot-reloads don't open new pools.
const globalForDb = globalThis as unknown as { gharcarePool?: mysql.Pool; gharcareDb?: Db };

/**
 * Shared connection pool. Hostinger allows 75 connections per DB user across
 * all processes (www + bare domain + cron), so stay well under that.
 */
function createPool(url: string): mysql.Pool {
  return mysql.createPool({
    uri: url,
    connectionLimit: 10,
    waitForConnections: true,
    // Store and read DATETIME as UTC (ADR-012); shown in IST by lib/utils/dates.ts.
    timezone: "Z",
    dateStrings: false,
    supportBigNumbers: true,
    enableKeepAlive: true,
  });
}

/** Returns the Drizzle client, or null when DATABASE_URL isn't set. */
export function getDb(): Db | null {
  const url = getDatabaseUrl();
  if (!url) return null;
  if (!globalForDb.gharcareDb) {
    globalForDb.gharcarePool = createPool(url);
    globalForDb.gharcareDb = drizzle(globalForDb.gharcarePool, { schema, mode: "default" });
  }
  return globalForDb.gharcareDb;
}

/** Closes the pool (scripts and tests; the web server keeps it open). */
export async function closeDb(): Promise<void> {
  await globalForDb.gharcarePool?.end();
  globalForDb.gharcarePool = undefined;
  globalForDb.gharcareDb = undefined;
}

/** Like getDb() but throws — use in code paths that can't work without a database. */
export function requireDb(): Db {
  const db = getDb();
  if (!db) throw new Error("DATABASE_URL is not configured (see docs/guides/01-getting-started.md).");
  return db;
}

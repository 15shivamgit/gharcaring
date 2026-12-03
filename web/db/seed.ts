/**
 * `pnpm db:seed` — fills a migrated database with the catalog, service areas and default
 * settings (P2-T01; mechanics and demo users follow in P2-T02). Idempotent: inserts only what
 * is missing, never overwrites admin edits, so it is safe on staging/production too.
 */
import { existsSync } from "node:fs";
import mysql from "mysql2/promise";
import { drizzle } from "drizzle-orm/mysql2";
import * as schema from "@/lib/db/schema";
import { seedCatalog } from "./seed/catalog";

if (!process.env.DATABASE_URL && existsSync(".env.local")) process.loadEnvFile(".env.local");
const url = process.env.DATABASE_URL;
if (!url?.startsWith("mysql://")) {
  console.error("DATABASE_URL is not set (see .env.example).");
  process.exit(1);
}

async function main(url: string) {
  const pool = mysql.createPool({ uri: url, connectionLimit: 2, timezone: "Z" });
  try {
    const db = drizzle(pool, { schema, mode: "default" });
    const added = await seedCatalog(db);
    console.log(
      `Seed done — added ${added.categories} categories, ${added.areas} areas, ${added.settings} settings (existing rows kept).`,
    );
  } finally {
    await pool.end();
  }
}

main(url).catch((error) => {
  console.error(error);
  process.exit(1);
});

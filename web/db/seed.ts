/**
 * `pnpm db:seed` — fills a migrated database with the catalog, service areas and default
 * settings (P2-T01). Idempotent: inserts only what is missing, never overwrites admin edits,
 * so it is safe on staging/production too.
 *
 * `pnpm db:seed --demo` also adds demo users (admin, customers, mechanics — db/seed/demo.ts)
 * for development and CI. Refused when NODE_ENV=production.
 */
import { existsSync } from "node:fs";
import mysql from "mysql2/promise";
import { drizzle } from "drizzle-orm/mysql2";
import * as schema from "@/lib/db/schema";
import { seedCatalog } from "./seed/catalog";
import { seedDemoUsers } from "./seed/demo";

const demo = process.argv.includes("--demo");
if (demo && process.env.NODE_ENV === "production") {
  console.error("Refusing to create demo users with NODE_ENV=production.");
  process.exit(1);
}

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
    if (demo) console.log(`Demo users added: ${await seedDemoUsers(db)} (log in with 99999000xx + OTP 123456).`);
  } finally {
    await pool.end();
  }
}

main(url).catch((error) => {
  console.error(error);
  process.exit(1);
});

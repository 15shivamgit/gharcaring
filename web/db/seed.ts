/**
 * `pnpm db:seed` — fills a migrated database with the catalog, service areas and default
 * settings (P2-T01). Idempotent: inserts only what is missing, never overwrites admin edits,
 * so it is safe on staging/production too.
 *
 * `pnpm db:seed --demo` also adds demo users (admin, customers, mechanics — db/seed/demo.ts)
 * for development and CI. Refused when NODE_ENV=production.
 *
 * `pnpm db:seed --admin 98765xxxxx [--name "Full Name"]` creates (or promotes) the admin —
 * db/seed/admin.ts. Allowed in production; it is the only way to get an admin.
 *
 * `pnpm db:seed --set support_phone=+9198765xxxxx` sets one app setting (repeatable) —
 * db/seed/settings.ts. Allowed in production, until the admin Settings page exists (AC-T07).
 * The running site shows the new value within an hour (public settings cache), or after a restart.
 */
import { existsSync } from "node:fs";
import mysql from "mysql2/promise";
import { drizzle } from "drizzle-orm/mysql2";
import * as schema from "@/lib/db/schema";
import { seedCatalog } from "./seed/catalog";
import { seedDemoUsers } from "./seed/demo";
import { seedAdmin } from "./seed/admin";
import { setSettingFromCli } from "./seed/settings";

const demo = process.argv.includes("--demo");
const argValue = (flag: string) => {
  const i = process.argv.indexOf(flag);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const adminPhone = argValue("--admin");
const assignments = process.argv.flatMap((a, i) => (a === "--set" ? [process.argv[i + 1] ?? ""] : []));
if (process.argv.includes("--admin") && !adminPhone) {
  console.error('Usage: pnpm db:seed --admin 98765xxxxx [--name "Full Name"]');
  process.exit(1);
}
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
      `Seed done — added ${added.categories} categories, ${added.areas} areas, ${added.settings} settings, ${added.plans} plans (existing rows kept).`,
    );
    if (demo) console.log(`Demo users added: ${await seedDemoUsers(db)} (log in with 99999000xx + OTP 123456).`);
    for (const assignment of assignments) {
      const { key, value } = await setSettingFromCli(db, assignment);
      console.log(`Setting ${key} = ${JSON.stringify(value)}`);
    }
    if (adminPhone) {
      const result = await seedAdmin(db, adminPhone, argValue("--name"));
      console.log(`Admin ${result}. They log in with that number and finish name + consent on first login.`);
    }
  } finally {
    await pool.end();
  }
}

main(url).catch((error) => {
  console.error(error);
  process.exit(1);
});

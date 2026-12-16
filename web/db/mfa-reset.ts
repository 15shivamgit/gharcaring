/**
 * `pnpm staff:mfa-reset --phone 98765xxxxx` — removes a staff member's two-step sign-in after they
 * lost their phone and every backup code (P8-T04, guides/05 §4.1). Check who they are first.
 */
import { existsSync } from "node:fs";
import mysql from "mysql2/promise";
import { drizzle } from "drizzle-orm/mysql2";
import * as schema from "@/lib/db/schema";
import { resetStaffMfaByPhone } from "./seed/mfa-reset";

const i = process.argv.indexOf("--phone");
const phone = i >= 0 ? process.argv[i + 1] : undefined;
if (!phone) {
  console.error("Usage: pnpm staff:mfa-reset --phone 98765xxxxx");
  process.exit(1);
}
if (!process.env.DATABASE_URL && existsSync(".env.local")) process.loadEnvFile(".env.local");
const url = process.env.DATABASE_URL;
if (!url?.startsWith("mysql://")) {
  console.error("DATABASE_URL is not set (see .env.example).");
  process.exit(1);
}

async function main(url: string, phone: string) {
  const pool = mysql.createPool({ uri: url, connectionLimit: 1, timezone: "Z" });
  try {
    const result = await resetStaffMfaByPhone(drizzle(pool, { schema, mode: "default" }), phone);
    console.log(
      result === "reset"
        ? "Two-step sign-in removed and every session ended. They set it up again at their next sign-in."
        : "That account has no two-step sign-in yet; nothing changed.",
    );
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

void main(url, phone);

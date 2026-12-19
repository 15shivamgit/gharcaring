/**
 * `pnpm db:backup [--dir <folder>]` — the weekly database backup by hand (P8-T09, guides/07 §7):
 * every table of DATABASE_URL as one gzip SQL file in --dir, else BACKUP_DIR, else ../.backups.
 * Backups older than 4 weeks in that folder are deleted (the newest is always kept).
 */
import { existsSync } from "node:fs";
import path from "node:path";
import { backupDir, writeBackup } from "@/lib/backup/store";

if (!process.env.DATABASE_URL && existsSync(".env.local")) process.loadEnvFile(".env.local");
const i = process.argv.indexOf("--dir");
const dirArg = i >= 0 ? process.argv[i + 1] : undefined;
const url = process.env.DATABASE_URL;
if (!url?.startsWith("mysql://")) {
  console.error("DATABASE_URL is not set (see .env.example).");
  process.exit(1);
}
const dir = dirArg ? path.resolve(dirArg) : backupDir({ ...process.env, NODE_ENV: "development" });

async function main(url: string, dir: string) {
  const started = Date.now();
  try {
    const result = await writeBackup({ url, dir });
    const tables = Object.keys(result.manifest.tables).length;
    const mb = (result.bytes / 1024 / 1024).toFixed(2);
    console.log(`Backup written: ${result.file}`);
    console.log(`${mb} MB · ${tables} tables · ${result.rows} rows · ${((Date.now() - started) / 1000).toFixed(1)} s`);
    if (result.pruned.length > 0) console.log(`Deleted ${result.pruned.length} old backup file(s).`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}

void main(url, dir as string);

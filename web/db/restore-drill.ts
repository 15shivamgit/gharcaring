/**
 * The restore drill (P8-T09, guides/09 §3):
 *   RESTORE_DATABASE_URL=mysql://user:pass@host:port/<empty database> pnpm db:restore-drill [--file <backup.sql.gz>] [--env staging]
 * Loads the backup (default: the newest in BACKUP_DIR or ../.backups) into that EMPTY database,
 * checks every table's row count against the backup's manifest and prints a line for the drill
 * log. Refuses a database that already has tables, and the database in DATABASE_URL.
 */
import { existsSync } from "node:fs";
import path from "node:path";
import { latestBackup, backupDir } from "@/lib/backup/store";
import { restoreBackup } from "@/lib/backup/restore";

if (!process.env.DATABASE_URL && existsSync(".env.local")) process.loadEnvFile(".env.local");

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function where(url: string | undefined): string | null {
  try {
    const u = new URL(url ?? "");
    return `${u.hostname}:${u.port || "3306"}${u.pathname}`;
  } catch {
    return null;
  }
}

async function main() {
  const target = process.env.RESTORE_DATABASE_URL;
  if (!target?.startsWith("mysql://") || !where(target)?.match(/\/[^/]+$/)) {
    console.error("Set RESTORE_DATABASE_URL to a new, empty database: mysql://user:pass@host:port/name");
    return 1;
  }
  if (where(target) === where(process.env.DATABASE_URL)) {
    console.error("RESTORE_DATABASE_URL is the app's own database (DATABASE_URL). Use a new, empty one.");
    return 1;
  }
  const fileArg = arg("--file");
  const file = fileArg ? path.resolve(fileArg) : await latestBackup(backupDir({ ...process.env, NODE_ENV: "development" }) as string);
  if (!file || !existsSync(file)) {
    console.error(fileArg ? `No such file: ${fileArg}` : "No backup found. Run `pnpm db:backup` or pass --file.");
    return 1;
  }

  console.log(`Restoring ${path.basename(file)} …`);
  const result = await restoreBackup({ file, targetUrl: target });
  const tables = Object.keys(result.counts).length;
  const rows = Object.values(result.counts).reduce((sum, n) => sum + n, 0);
  const seconds = (result.ms / 1000).toFixed(1);
  console.log(`Loaded ${result.statements} statements into "${result.database}" in ${seconds} s.`);
  console.log(`${tables} tables, ${rows} rows. Backup made ${result.manifest?.createdAt ?? "(unknown — no manifest)"}.`);
  if (!result.manifest) console.log("The file has no manifest line: it is cut off or not a GharCare backup.");
  for (const m of result.mismatches) console.log(`  ✗ ${m.table}: backup ${m.expected ?? "—"}, restored ${m.actual ?? "—"}`);
  console.log(result.ok ? "All row counts match the backup. ✓" : "The restore does NOT match the backup. ✗");

  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
  const env = arg("--env") ?? "local";
  const made = result.manifest?.createdAt.slice(0, 10) ?? "?";
  console.log("\nDrill log line (guides/09 §6):");
  console.log(`| ${today} | ${env} | restore of the ${made} backup | ${seconds} s | ${tables} tables, ${rows} rows, ${result.ok ? "counts match" : "MISMATCH"} |`);
  console.log(`\nDrop the temporary database "${result.database}" when you are done.`);
  return result.ok ? 0 : 1;
}

main().then(
  (code) => (process.exitCode = code),
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  },
);

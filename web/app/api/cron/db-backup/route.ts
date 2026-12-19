import path from "node:path";
import { cronGuard } from "@/lib/cron/auth";
import { runCronJob } from "@/lib/cron/run";
import { backupDir, writeBackup } from "@/lib/backup/store";
import { getDatabaseUrl } from "@/lib/db/env";

/**
 * Hostinger cron, weekly (P8-T09, guides/07 §7): the whole database as one gzip SQL file in
 * `BACKUP_DIR`; backups older than 4 weeks are deleted (the newest is always kept). The owner
 * copies the newest file off the server every week (guides/09 §5). `x-cron-secret` required.
 * Answers `{ file, bytes, tables, rows, pruned }` — the file's name only, never its path.
 */
export async function GET(request: Request) {
  const denied = cronGuard(request);
  if (denied) return denied;
  const url = getDatabaseUrl();
  if (!url) return json({ error: "NO_DATABASE" }, 503);
  const dir = backupDir();
  if (!dir) return json({ error: "NO_BACKUP_DIR" }, 503);
  const result = await runCronJob("db-backup", () => writeBackup({ url, dir }));
  return json(
    {
      file: path.basename(result.file),
      bytes: result.bytes,
      tables: Object.keys(result.manifest.tables).length,
      rows: result.rows,
      pruned: result.pruned.length,
    },
    200,
  );
}

export const POST = GET;

function json(body: unknown, status: number) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

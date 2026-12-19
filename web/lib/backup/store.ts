import { access, open, readdir, mkdir, rename, rm, stat } from "node:fs/promises";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { createGzip } from "node:zlib";
import type { Connection } from "mysql2";
import { backupConnection, dumpDatabase } from "./dump";
import { backupFileName, backupTime, expiredBackups, isStalePart, type Manifest } from "./sql";

/*
 * Backup files on disk (P8-T09, guides/07 §7). `BACKUP_DIR` sits outside `public/` and outside the
 * deployed app folder (like `UPLOADS_DIR`), so a backup is never served and survives a redeploy.
 * A file is written as `<name>.part` and renamed when complete; backups older than 4 weeks are
 * deleted, except the newest. `turbopackIgnore`: runtime paths, see lib/files/storage.ts.
 */

/** The backup folder, or null when production has none set (the cron then answers 503). */
export function backupDir(env: { BACKUP_DIR?: string; NODE_ENV?: string } = process.env): string | null {
  const configured = env.BACKUP_DIR?.trim();
  if (!configured && env.NODE_ENV === "production") return null;
  return path.resolve(/* turbopackIgnore: true */ configured || "../.backups");
}

export type BackupResult = { file: string; bytes: number; manifest: Manifest; rows: number; pruned: string[] };

/** Deletes expired backups and day-old `.part` leftovers; answers the names deleted. */
export async function pruneBackups(dir: string, now: Date): Promise<string[]> {
  const names = await readdir(/* turbopackIgnore: true */ dir);
  const stale: string[] = [];
  for (const name of names.filter((n) => n.endsWith(".part"))) {
    const info = await stat(/* turbopackIgnore: true */ path.join(dir, name));
    if (isStalePart(name, info.mtime, now)) stale.push(name);
  }
  const doomed = [...expiredBackups(names, now), ...stale];
  for (const name of doomed) await rm(/* turbopackIgnore: true */ path.join(dir, name), { force: true });
  return doomed;
}

/** The newest backup file in `dir` (by the time in its name), or null. */
export async function latestBackup(dir: string): Promise<string | null> {
  const names = await readdir(/* turbopackIgnore: true */ dir).catch(() => [] as string[]);
  const newest = names
    .map((name) => ({ name, at: backupTime(name) }))
    .filter((b): b is { name: string; at: Date } => b.at !== null)
    .sort((a, b) => b.at.getTime() - a.at.getTime())[0];
  return newest ? path.join(dir, newest.name) : null;
}

/** Dumps the database into `dir` as one gzip file, then prunes old backups. */
export async function writeBackup({
  url,
  dir,
  now = new Date(),
  connect = backupConnection,
}: {
  url: string;
  dir: string;
  now?: Date;
  connect?: (url: string) => Connection;
}): Promise<BackupResult> {
  await mkdir(/* turbopackIgnore: true */ dir, { recursive: true, mode: 0o700 });
  const file = path.join(dir, backupFileName(now));
  const part = `${file}.part`;
  const exists = await access(/* turbopackIgnore: true */ file).then(() => true, () => false);
  if (exists) throw new Error("BACKUP_EXISTS"); // a second run in the same second never overwrites
  // Opened first, so a folder without write rights fails before any reading; "wx" never overwrites.
  const handle = await open(/* turbopackIgnore: true */ part, "wx", 0o600);
  const gzip = createGzip({ level: 6 });
  const written = pipeline(gzip, handle.createWriteStream());
  written.catch(() => {}); // awaited below; this only stops an early failure being "unhandled"
  const conn = connect(url);
  let manifest: Manifest;
  try {
    manifest = await dumpDatabase(conn, gzip, now);
    gzip.end();
    await written;
    conn.end();
  } catch (error) {
    conn.destroy();
    gzip.destroy();
    await written.catch(() => {});
    await rm(/* turbopackIgnore: true */ part, { force: true });
    throw error;
  }
  await rename(/* turbopackIgnore: true */ part, file);
  const bytes = (await stat(/* turbopackIgnore: true */ file)).size;
  const pruned = await pruneBackups(dir, now);
  const rows = Object.values(manifest.tables).reduce((sum, n) => sum + n, 0);
  return { file, bytes, manifest, rows, pruned };
}

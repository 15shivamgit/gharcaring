/*
 * The backup file's format (P8-T09, guides/07 §7): plain SQL that `mysql`, phpMyAdmin's import or
 * `pnpm db:restore-drill` can load into an EMPTY database. One statement per line (strings escape
 * their line breaks), no DROP statements (loading it into a database that already has the tables
 * fails instead of wiping them), and a closing `-- manifest {…}` line with every table's row count,
 * so a restore can be checked and a cut-off file is noticed. Pure functions; the I/O is in dump.ts
 * and restore.ts.
 */

export const BACKUP_PREFIX = "gharcare-";
export const BACKUP_SUFFIX = ".sql.gz";
const NAME = /^gharcare-(\d{4})-(\d{2})-(\d{2})T(\d{2})(\d{2})(\d{2})Z\.sql\.gz$/;

/** `gharcare-2026-12-20T213000Z.sql.gz` (UTC). Sorts by time. */
export function backupFileName(now: Date): string {
  const iso = now.toISOString(); // 2026-12-20T21:30:00.000Z
  return `${BACKUP_PREFIX}${iso.slice(0, 10)}T${iso.slice(11, 13)}${iso.slice(14, 16)}${iso.slice(17, 19)}Z${BACKUP_SUFFIX}`;
}

/** When a backup file was made, from its name; null for any other file. */
export function backupTime(name: string): Date | null {
  const m = NAME.exec(name);
  if (!m) return null;
  const [, y, mo, d, h, mi, s] = m;
  const at = new Date(`${y}-${mo}-${d}T${h}:${mi}:${s}Z`);
  return Number.isNaN(at.getTime()) ? null : at;
}

export const KEEP_DAYS = 28;
const DAY = 24 * 60 * 60 * 1000;

/**
 * Backups to delete: older than `keepDays`, except the newest one, which is always kept (a backup
 * that stopped for a month must not leave nothing). Files that aren't backups are never named.
 */
export function expiredBackups(names: string[], now: Date, keepDays = KEEP_DAYS): string[] {
  const dated = names.flatMap((name) => {
    const at = backupTime(name);
    return at ? [{ name, at }] : [];
  });
  dated.sort((a, b) => b.at.getTime() - a.at.getTime());
  return dated.slice(1).filter((b) => now.getTime() - b.at.getTime() > keepDays * DAY).map((b) => b.name);
}

/** A half-written file (`<name>.part`) from a run that died, once it is a day old. */
export function isStalePart(name: string, modifiedAt: Date, now: Date): boolean {
  return name.startsWith(BACKUP_PREFIX) && name.endsWith(".part") && now.getTime() - modifiedAt.getTime() > DAY;
}

export function quoteName(name: string): string {
  return "`" + name.replace(/`/g, "``") + "`";
}

/** MySQL's EXTRA says `STORED GENERATED` / `VIRTUAL GENERATED` (MariaDB also `PERSISTENT`); `DEFAULT_GENERATED` is an ordinary column. */
export function isGeneratedColumn(extra: string | null | undefined): boolean {
  return /\b(VIRTUAL|STORED|PERSISTENT) GENERATED\b/i.test(extra ?? "");
}

/** SHOW CREATE TABLE's statement on one line (its string values already escape their line breaks). */
export function oneLine(createTable: string): string {
  return createTable.replace(/\r?\n\s*/g, " ").trim();
}

export type Escape = (value: unknown) => string;

/** `INSERT INTO t (a,b) VALUES (…),(…);` — values escaped by mysql2 (strings keep `\n` escaped). */
export function insertStatement(table: string, columns: string[], rows: unknown[][], escape: Escape): string {
  const values = rows.map((row) => "(" + row.map((v) => escape(v)).join(",") + ")").join(",");
  return `INSERT INTO ${quoteName(table)} (${columns.map(quoteName).join(",")}) VALUES ${values};`;
}

export type Manifest = { database: string; createdAt: string; server: string; tables: Record<string, number> };

export function headerLines(m: Pick<Manifest, "database" | "createdAt" | "server">): string[] {
  return [
    `-- GharCare database backup (P8-T09). Load only into a new, empty database: guides/07 §7.`,
    `-- database ${m.database} · made ${m.createdAt} · server ${m.server}`,
    "SET NAMES utf8mb4;",
    "SET time_zone = '+00:00';",
    "SET FOREIGN_KEY_CHECKS = 0;",
    "SET UNIQUE_CHECKS = 0;",
    "SET SQL_MODE = 'NO_AUTO_VALUE_ON_ZERO';",
  ];
}

export function footerLines(m: Manifest): string[] {
  return ["SET FOREIGN_KEY_CHECKS = 1;", "SET UNIQUE_CHECKS = 1;", `-- manifest ${JSON.stringify(m)}`, "-- end"];
}

/** The `-- manifest {…}` line's content, or null for any other line (or a damaged one). */
export function parseManifest(line: string): Manifest | null {
  if (!line.startsWith("-- manifest ")) return null;
  try {
    const m = JSON.parse(line.slice("-- manifest ".length)) as Manifest;
    if (!m || typeof m !== "object" || typeof m.tables !== "object" || m.tables === null) return null;
    if (!Object.values(m.tables).every((n) => Number.isInteger(n) && n >= 0)) return null;
    return m;
  } catch {
    return null;
  }
}

/**
 * Collects a file's lines into statements: comment and blank lines are skipped, a statement ends
 * at a line ending with `;` (so a statement split over lines by hand still loads).
 */
export function statementCollector() {
  let pending = "";
  return {
    push(line: string): string | null {
      if (!pending && (line.startsWith("--") || line.trim() === "")) return null;
      pending = pending ? `${pending}\n${line}` : line;
      if (!line.trimEnd().endsWith(";")) return null;
      const done = pending;
      pending = "";
      return done;
    },
    /** Text left without its closing `;` (a cut-off file). */
    rest: () => pending,
  };
}

export type CountCheck = { table: string; expected: number | null; actual: number | null };

/** Tables whose restored row count differs from the manifest, plus tables only one side has. */
export function countMismatches(expected: Record<string, number>, actual: Record<string, number>): CountCheck[] {
  const names = [...new Set([...Object.keys(expected), ...Object.keys(actual)])].sort();
  return names
    .map((table) => ({ table, expected: expected[table] ?? null, actual: actual[table] ?? null }))
    .filter((c) => c.expected !== c.actual);
}

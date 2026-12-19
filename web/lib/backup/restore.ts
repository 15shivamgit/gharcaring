import { createReadStream } from "node:fs";
import { createInterface } from "node:readline";
import { createGunzip } from "node:zlib";
import mysql from "mysql2/promise";
import { countMismatches, parseManifest, quoteName, statementCollector, type CountCheck, type Manifest } from "./sql";

/*
 * The restore drill (P8-T09, guides/07 §7, guides/09): loads a backup file into an EMPTY database
 * (a temporary one made in hPanel or local Docker — never the live one) and checks each table's
 * row count against the file's manifest. Refuses a database that already has tables.
 */

export type RestoreResult = {
  database: string;
  manifest: Manifest | null;
  statements: number;
  counts: Record<string, number>;
  mismatches: CountCheck[];
  /** Loaded completely (manifest found, nothing cut off) and every count matches. */
  ok: boolean;
  ms: number;
};

export class RestoreError extends Error {
  constructor(readonly code: "RESTORE_NO_DATABASE" | "RESTORE_TARGET_NOT_EMPTY") {
    super(code);
    this.name = "RestoreError";
  }
}

async function tableCounts(conn: mysql.Connection): Promise<Record<string, number>> {
  const [rows] = await conn.query(
    "SELECT TABLE_NAME AS name FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE' ORDER BY TABLE_NAME",
  );
  const counts: Record<string, number> = {};
  for (const { name } of rows as { name: string }[]) {
    const [count] = await conn.query(`SELECT COUNT(*) AS n FROM ${quoteName(name)}`);
    counts[name] = Number((count as { n: number | string }[])[0]?.n ?? 0);
  }
  return counts;
}

export async function restoreBackup({ file, targetUrl, clock = Date.now }: { file: string; targetUrl: string; clock?: () => number }): Promise<RestoreResult> {
  const conn = await mysql.createConnection({ uri: targetUrl, timezone: "Z", multipleStatements: false });
  try {
    const [dbRows] = await conn.query("SELECT DATABASE() AS name");
    const database = (dbRows as { name: string | null }[])[0]?.name;
    if (!database) throw new RestoreError("RESTORE_NO_DATABASE");
    if (Object.keys(await tableCounts(conn)).length > 0) throw new RestoreError("RESTORE_TARGET_NOT_EMPTY");

    const started = clock();
    const input = createReadStream(/* turbopackIgnore: true */ file);
    const gunzip = createGunzip();
    input.on("error", (error) => gunzip.destroy(error));
    const lines = createInterface({ input: input.pipe(gunzip), crlfDelay: Infinity });
    const collect = statementCollector();
    let manifest: Manifest | null = null;
    let statements = 0;
    for await (const line of lines) {
      const found = parseManifest(line);
      if (found) {
        manifest = found;
        continue;
      }
      const statement = collect.push(line);
      if (statement) {
        await conn.query(statement);
        statements += 1;
      }
    }
    const counts = await tableCounts(conn);
    const mismatches = countMismatches(manifest?.tables ?? {}, counts);
    const ok = manifest !== null && collect.rest() === "" && mismatches.length === 0;
    return { database, manifest, statements, counts, mismatches, ok, ms: clock() - started };
  } finally {
    await conn.end().catch(() => {});
  }
}

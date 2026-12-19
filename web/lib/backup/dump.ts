import type { Writable } from "node:stream";
import mysql, { type Connection } from "mysql2";
import { footerLines, headerLines, insertStatement, isGeneratedColumn, oneLine, quoteName, type Manifest } from "./sql";

/*
 * The app's own database export (P8-T09, guides/07 §7): every table of the connection's database,
 * read inside one consistent snapshot (InnoDB, REPEATABLE READ), so the tables match each other
 * even while bookings keep coming in. Works where `mysqldump` doesn't exist (Hostinger, P0-T13)
 * and needs only the app user's SELECT right. Generated columns are left out of
 * the INSERTs: the database computes them again on load.
 */

const BATCH_ROWS = 500;
const BATCH_BYTES = 256 * 1024;

/**
 * A connection that reads every value back exactly as stored: dates as text (no time-zone
 * shifts), big numbers and decimals as strings, JSON as text, binary and geometry as bytes.
 */
export function backupConnection(url: string): Connection {
  const conn = mysql.createConnection({
    uri: url,
    dateStrings: true,
    supportBigNumbers: true,
    bigNumberStrings: true,
    decimalNumbers: false,
    jsonStrings: true,
    timezone: "Z",
    typeCast(field, next) {
      return field.type === "GEOMETRY" ? field.buffer() : next();
    },
  });
  // Errors reach the queries that are waiting; a stray one on an idle connection must not stop the server.
  conn.on("error", () => {});
  return conn;
}

/** Waits until `out` takes more data; fails when it errors or closes first (disk full, file gone). */
function drained(out: Writable): Promise<void> {
  return new Promise((resolve, reject) => {
    const done = (error?: unknown) => {
      out.off("drain", ok);
      out.off("close", closed);
      out.off("error", done);
      if (error) reject(error instanceof Error ? error : new Error(String(error)));
      else resolve();
    };
    const ok = () => done();
    const closed = () => done(out.errored ?? new Error("BACKUP_OUTPUT_CLOSED"));
    out.on("drain", ok);
    out.on("close", closed);
    out.on("error", done);
  });
}

async function put(out: Writable, text: string): Promise<void> {
  if (out.destroyed || out.errored) throw out.errored ?? new Error("BACKUP_OUTPUT_CLOSED");
  if (!out.write(text)) await drained(out);
}

type ColumnRow = { t: string; c: string; extra: string | null };

/**
 * Writes the whole database as SQL text to `out` (not ended here) and answers the manifest. On an
 * error the caller destroys the connection, which also ends the read-only transaction.
 */
export async function dumpDatabase(conn: Connection, out: Writable, now = new Date()): Promise<Manifest> {
  const db = conn.promise();
  await db.query("SET SESSION time_zone = '+00:00'");
  await db.query("SET SESSION TRANSACTION ISOLATION LEVEL REPEATABLE READ");
  await db.query("START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY");
  const [infoRows] = await db.query("SELECT DATABASE() AS name, VERSION() AS server");
  const info = (infoRows as { name: string | null; server: string }[])[0];
  if (!info?.name) throw new Error("BACKUP_NO_DATABASE");
  const [tableRows] = await db.query(
    "SELECT TABLE_NAME AS name FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE' ORDER BY TABLE_NAME",
  );
  const [columnRows] = await db.query(
    "SELECT TABLE_NAME AS t, COLUMN_NAME AS c, EXTRA AS extra FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() ORDER BY TABLE_NAME, ORDINAL_POSITION",
  );
  const columns = new Map<string, string[]>();
  for (const col of columnRows as ColumnRow[]) {
    if (isGeneratedColumn(col.extra)) continue;
    columns.set(col.t, [...(columns.get(col.t) ?? []), col.c]);
  }

  const manifest: Manifest = { database: info.name, createdAt: now.toISOString(), server: info.server, tables: {} };
  await put(out, headerLines(manifest).join("\n") + "\n");

  for (const { name } of tableRows as { name: string }[]) {
    const [createRows] = await db.query(`SHOW CREATE TABLE ${quoteName(name)}`);
    const create = (createRows as Record<string, string>[])[0]?.["Create Table"];
    if (!create) throw new Error("BACKUP_NO_TABLE_DEFINITION");
    await put(out, `\n-- table ${name}\n${oneLine(create)};\n`);

    const cols = columns.get(name) ?? [];
    let count = 0;
    if (cols.length > 0) {
      let batch: unknown[][] = [];
      let bytes = 0;
      const flush = async () => {
        if (batch.length === 0) return;
        await put(out, insertStatement(name, cols, batch, (v) => mysql.escape(v as Parameters<typeof mysql.escape>[0])) + "\n");
        batch = [];
        bytes = 0;
      };
      const rows = conn.query({ sql: `SELECT ${cols.map(quoteName).join(",")} FROM ${quoteName(name)}`, rowsAsArray: true }).stream();
      for await (const row of rows as AsyncIterable<unknown[]>) {
        batch.push(row);
        count += 1;
        bytes += row.reduce<number>((sum, v) => sum + (typeof v === "string" ? v.length : Buffer.isBuffer(v) ? v.length * 2 : 8), 0);
        if (batch.length >= BATCH_ROWS || bytes >= BATCH_BYTES) await flush();
      }
      await flush();
    }
    manifest.tables[name] = count;
  }

  await put(out, "\n" + footerLines(manifest).join("\n") + "\n");
  await db.query("COMMIT");
  return manifest;
}

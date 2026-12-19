import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtemp, readdir, readFile, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import mysql from "mysql2/promise";
import { eq } from "drizzle-orm";
import { GET } from "@/app/api/cron/db-backup/route";
import { backupDir, latestBackup, pruneBackups, writeBackup } from "@/lib/backup/store";
import { restoreBackup } from "@/lib/backup/restore";
import { backupFileName } from "@/lib/backup/sql";
import { closeDb, requireDb } from "@/lib/db/client";
import { cronRuns } from "@/lib/db/schema";

// P8-T09: the database backup and the restore drill, end to end on two throwaway databases.
// Creating databases needs the local/CI container's root user (docker-compose.yml); DB_ROOT_URL overrides it.

const appUrl = new URL(process.env.DATABASE_URL as string);
const rootUrl = process.env.DB_ROOT_URL ?? `mysql://root:gharcare-root@${appUrl.host}/`;
const SRC = "gharcare_backup_src";
const DST = "gharcare_backup_dst";
const urlFor = (name: string) => {
  const u = new URL(appUrl);
  u.pathname = `/${name}`;
  return u.toString();
};
const DAY = 24 * 60 * 60 * 1000;

let root: mysql.Connection;
let dir: string;

async function freshDatabase(name: string) {
  await root.query(`DROP DATABASE IF EXISTS \`${name}\``);
  await root.query(`CREATE DATABASE \`${name}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci`);
  await root.query(`GRANT ALL ON \`${name}\`.* TO ?@'%'`, [decodeURIComponent(appUrl.username)]);
}

/** Every value back as text, so the two databases compare exactly. */
async function rows(database: string, sql: string) {
  const conn = await mysql.createConnection({ uri: urlFor(database), dateStrings: true, supportBigNumbers: true, bigNumberStrings: true, jsonStrings: true });
  try {
    return (await conn.query(sql))[0] as Record<string, unknown>[];
  } finally {
    await conn.end();
  }
}

const TRICKY = "line one\nline two\r\n\ttab 'single' \"double\" back\\slash ; -- not a comment\0end 🙂 नमस्ते";

beforeAll(async () => {
  // The throwaway container's root has never signed in over TLS, so it fetches the server's key (tests only).
  root = await mysql.createConnection({ uri: rootUrl, multipleStatements: true, allowPublicKeyRetrieval: true });
  await freshDatabase(SRC);
  await root.query(`
    CREATE TABLE \`${SRC}\`.\`parents\` (\`id\` int NOT NULL AUTO_INCREMENT PRIMARY KEY, \`name\` varchar(40) NOT NULL) ENGINE=InnoDB;
    CREATE TABLE \`${SRC}\`.\`probe\` (
      \`id\` bigint unsigned NOT NULL AUTO_INCREMENT PRIMARY KEY,
      \`parent_id\` int NULL,
      \`label\` varchar(200) NOT NULL,
      \`body\` text NULL,
      \`data\` json NULL,
      \`at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      \`on_day\` date NULL,
      \`amount\` decimal(12,2) NULL,
      \`big\` bigint unsigned NULL,
      \`ratio\` double NULL,
      \`flag\` tinyint(1) NOT NULL DEFAULT 0,
      \`bits\` bit(8) NULL,
      \`bytes\` varbinary(16) NULL,
      \`upper_label\` varchar(200) GENERATED ALWAYS AS (UPPER(\`label\`)) STORED,
      \`label_len\` int GENERATED ALWAYS AS (CHAR_LENGTH(\`label\`)) VIRTUAL,
      UNIQUE KEY \`probe_upper\` (\`upper_label\`),
      CONSTRAINT \`probe_parent\` FOREIGN KEY (\`parent_id\`) REFERENCES \`parents\` (\`id\`)
    ) ENGINE=InnoDB;
    CREATE TABLE \`${SRC}\`.\`empty_one\` (\`id\` int PRIMARY KEY) ENGINE=InnoDB;
    CREATE VIEW \`${SRC}\`.\`probe_view\` AS SELECT \`id\` FROM \`${SRC}\`.\`probe\`;
  `);
  // A table that sorts before the one it points at: it still loads, because the file turns foreign-key checks off.
  await root.query(`CREATE TABLE \`${SRC}\`.\`a_child\` (\`id\` int PRIMARY KEY, \`probe_id\` bigint unsigned NOT NULL, CONSTRAINT \`child_probe\` FOREIGN KEY (\`probe_id\`) REFERENCES \`probe\` (\`id\`)) ENGINE=InnoDB`);
  await root.query(`INSERT INTO \`${SRC}\`.\`parents\` (\`name\`) VALUES ('first'), ('second')`);
  const insert = `INSERT INTO \`${SRC}\`.\`probe\` (parent_id, label, body, data, at, on_day, amount, big, ratio, flag, bits, bytes) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`;
  await root.query(insert, [1, "tricky", TRICKY, JSON.stringify({ text: TRICKY, n: 1.5, list: [1, null, "x"] }), "2026-12-20 21:30:00.123", "2026-02-28", "12345678.90", "18446744073709551615", 0.1 + 0.2, 1, Buffer.from([0b10100101]), Buffer.from([0, 1, 2, 255, 10, 13, 39, 92])]);
  await root.query(insert, [null, "nulls", null, null, "1970-01-01 00:00:01.000", null, null, null, null, 0, null, null]);
  // Enough rows for several INSERT batches.
  const many = Array.from({ length: 1200 }, (_, i) => [2, `row ${i}`, "x".repeat(i % 50), "2026-01-01 00:00:00.000"]);
  await root.query(`INSERT INTO \`${SRC}\`.\`probe\` (parent_id, label, body, at) VALUES ?`, [many]);
  await root.query(`INSERT INTO \`${SRC}\`.\`a_child\` VALUES (1, 1)`);
  dir = await mkdtemp(path.join(tmpdir(), "gharcare-backups-"));
});

afterAll(async () => {
  await root?.query(`DROP DATABASE IF EXISTS \`${SRC}\`; DROP DATABASE IF EXISTS \`${DST}\``);
  await root?.end();
  await rm(dir, { recursive: true, force: true });
  await closeDb();
});

describe("backup and restore", () => {
  it("a backup loads into an empty database with every value, generated column and counter intact", async () => {
    const now = new Date("2026-12-20T21:30:00Z");
    const result = await writeBackup({ url: urlFor(SRC), dir, now });
    expect(path.basename(result.file)).toBe(backupFileName(now));
    expect(result.manifest.tables).toEqual({ a_child: 1, empty_one: 0, parents: 2, probe: 1202 });
    expect(result.rows).toBe(1205);
    expect(result.bytes).toBeGreaterThan(0);
    expect(await readdir(dir)).toEqual([path.basename(result.file)]); // no .part left
    await expect(writeBackup({ url: urlFor(SRC), dir, now })).rejects.toThrow("BACKUP_EXISTS");

    const text = gunzipSync(await readFile(result.file)).toString("utf8");
    expect(text).not.toMatch(/DROP /); // never wipes what's already there
    expect(text).not.toContain("probe_view"); // views are not data
    expect(text.trimEnd().endsWith("-- end")).toBe(true);

    await freshDatabase(DST);
    const restored = await restoreBackup({ file: result.file, targetUrl: urlFor(DST) });
    expect(restored.ok).toBe(true);
    expect(restored.database).toBe(DST);
    expect(restored.mismatches).toEqual([]);
    expect(restored.counts).toEqual(result.manifest.tables);
    expect(restored.ms).toBeGreaterThanOrEqual(0);

    const all = "SELECT * FROM `probe` ORDER BY id";
    const [src, dst] = [await rows(SRC, all), await rows(DST, all)];
    expect(dst).toEqual(src);
    const firstRow = dst[0];
    expect(firstRow).toMatchObject({ body: TRICKY, upper_label: "TRICKY", label_len: 6, big: "18446744073709551615", amount: "12345678.90", at: "2026-12-20 21:30:00.123" });
    const sums = async (db: string) => rows(db, "CHECKSUM TABLE `probe`, `parents`, `a_child`");
    expect((await sums(DST)).map((r) => r.Checksum)).toEqual((await sums(SRC)).map((r) => r.Checksum));
    // AUTO_INCREMENT carries over: the next row gets the same id in both.
    const next = async (db: string) => rows(db, `SELECT AUTO_INCREMENT AS n FROM information_schema.TABLES WHERE TABLE_SCHEMA = '${db}' AND TABLE_NAME = 'probe'`);
    expect(await next(DST)).toEqual(await next(SRC));

    // Never over a database that has tables, and never without one.
    await expect(restoreBackup({ file: result.file, targetUrl: urlFor(DST) })).rejects.toThrow("RESTORE_TARGET_NOT_EMPTY");
    await expect(restoreBackup({ file: result.file, targetUrl: rootUrl })).rejects.toThrow("RESTORE_NO_DATABASE");
  });

  it("a cut-off file is reported, not passed", async () => {
    const file = (await latestBackup(dir)) as string;
    const lines = gunzipSync(await readFile(file)).toString("utf8").split("\n");
    const cut = path.join(dir, "cut.sql.gz");
    // Lose the end of the file, ending inside a statement.
    const keep = lines.findIndex((l) => l.startsWith("INSERT INTO `probe`"));
    await writeFile(cut, gzipSync(lines.slice(0, keep).join("\n") + "\nINSERT INTO `probe` (`id`) VALUES\n"));
    await freshDatabase(DST);
    const restored = await restoreBackup({ file: cut, targetUrl: urlFor(DST) });
    expect(restored.ok).toBe(false);
    expect(restored.manifest).toBeNull();
    await rm(cut);
  });

  it("a failed backup leaves no file behind", async () => {
    const bad = new URL(urlFor(SRC));
    bad.password = "wrong-password";
    await expect(writeBackup({ url: bad.toString(), dir, now: new Date("2026-12-21T00:00:00Z") })).rejects.toThrow();
    expect((await readdir(dir)).filter((n) => n.includes("2026-12-21"))).toEqual([]);
  });

  it("keeps four weeks, always the newest, and clears day-old leftovers", async () => {
    const own = await mkdtemp(path.join(tmpdir(), "gharcare-prune-"));
    const now = new Date("2026-12-20T21:30:00Z");
    const name = (daysAgo: number) => backupFileName(new Date(now.getTime() - daysAgo * DAY));
    for (const n of [name(1), name(20), name(35), name(70), "keep-me.txt"]) await writeFile(path.join(own, n), "x");
    const oldPart = `${name(3)}.part`;
    const newPart = `${name(0)}.part`;
    await writeFile(path.join(own, oldPart), "x");
    await writeFile(path.join(own, newPart), "x");
    const threeDaysAgo = new Date(now.getTime() - 3 * DAY);
    await utimes(path.join(own, oldPart), threeDaysAgo, threeDaysAgo);
    await utimes(path.join(own, newPart), now, now);

    expect((await pruneBackups(own, now)).sort()).toEqual([name(35), name(70), oldPart].sort());
    expect((await readdir(own)).sort()).toEqual([name(1), name(20), newPart, "keep-me.txt"].sort());
    expect(await latestBackup(own)).toBe(path.join(own, name(1)));
    expect(await latestBackup(path.join(own, "missing"))).toBeNull();
    await rm(own, { recursive: true, force: true });
  });

  it("the folder: BACKUP_DIR, a local default, none on a production server without it", () => {
    expect(backupDir({ BACKUP_DIR: " /srv/backups " })).toBe(path.resolve("/srv/backups"));
    expect(backupDir({ NODE_ENV: "development" })).toBe(path.resolve("../.backups"));
    expect(backupDir({ NODE_ENV: "production" })).toBeNull();
  });
});

describe("cron db-backup", () => {
  const secret = "test-cron-secret-0123456789abcdef-backup";
  const call = (headers: Record<string, string> = {}) => GET(new Request("http://localhost/api/cron/db-backup", { headers }));

  it("needs the secret and a folder; writes a backup and records the run", { timeout: 120_000 }, async () => {
    const saved = { secret: process.env.CRON_SECRET, dir: process.env.BACKUP_DIR, env: process.env.NODE_ENV };
    const own = await mkdtemp(path.join(tmpdir(), "gharcare-cron-backup-"));
    const env = process.env as Record<string, string | undefined>;
    try {
      process.env.CRON_SECRET = secret;
      expect((await call()).status).toBe(401);

      env.NODE_ENV = "production";
      delete process.env.BACKUP_DIR;
      const off = await call({ "x-cron-secret": secret });
      expect(off.status).toBe(503);
      expect(await off.json()).toEqual({ error: "NO_BACKUP_DIR" });
      env.NODE_ENV = saved.env;

      process.env.BACKUP_DIR = own;
      const res = await call({ "x-cron-secret": secret });
      expect(res.status).toBe(200);
      expect(res.headers.get("cache-control")).toBe("private, no-store");
      const body = (await res.json()) as { file: string; bytes: number; tables: number; rows: number; pruned: number };
      expect(body.file).toMatch(/^gharcare-.*Z\.sql\.gz$/); // the name, never the server path
      expect(body.tables).toBeGreaterThan(50);
      expect(body.bytes).toBeGreaterThan(0);
      expect(await readdir(own)).toEqual([body.file]);
      const [run] = await requireDb().select().from(cronRuns).where(eq(cronRuns.job, "db-backup"));
      expect(run?.lastStatus).toBe("ok");
    } finally {
      process.env.CRON_SECRET = saved.secret;
      env.NODE_ENV = saved.env;
      if (saved.dir === undefined) delete process.env.BACKUP_DIR;
      else process.env.BACKUP_DIR = saved.dir;
      await rm(own, { recursive: true, force: true });
    }
  });
});

import { describe, expect, it } from "vitest";
import {
  backupFileName,
  backupTime,
  countMismatches,
  expiredBackups,
  footerLines,
  headerLines,
  insertStatement,
  isGeneratedColumn,
  isStalePart,
  oneLine,
  parseManifest,
  quoteName,
  statementCollector,
  type Manifest,
} from "./sql";

const DAY = 24 * 60 * 60 * 1000;
const at = (iso: string) => new Date(iso);

describe("file names", () => {
  it("name and time go both ways, in UTC", () => {
    const now = at("2026-12-20T21:30:05.123Z");
    expect(backupFileName(now)).toBe("gharcare-2026-12-20T213005Z.sql.gz");
    expect(backupTime(backupFileName(now))).toEqual(at("2026-12-20T21:30:05Z"));
  });

  it("other files have no time", () => {
    expect(backupTime("notes.txt")).toBeNull();
    expect(backupTime("gharcare-2026-12-20T213005Z.sql.gz.part")).toBeNull();
    expect(backupTime("gharcare-2026-13-45T999999Z.sql.gz")).toBeNull(); // looks right, isn't a date
  });
});

describe("retention", () => {
  const now = at("2026-12-20T21:30:00Z");
  const name = (daysAgo: number) => backupFileName(new Date(now.getTime() - daysAgo * DAY));

  it("deletes backups older than 4 weeks, never other files", () => {
    const names = [name(0), name(7), name(27), name(29), name(60), "readme.txt"];
    expect(expiredBackups(names, now).sort()).toEqual([name(29), name(60)].sort());
  });

  it("always keeps the newest, however old", () => {
    expect(expiredBackups([name(40), name(90)], now)).toEqual([name(90)]);
    expect(expiredBackups([name(90)], now)).toEqual([]);
    expect(expiredBackups([], now)).toEqual([]);
  });

  it("a half-written file goes after a day", () => {
    const part = `${name(0)}.part`;
    expect(isStalePart(part, new Date(now.getTime() - 2 * DAY), now)).toBe(true);
    expect(isStalePart(part, new Date(now.getTime() - 60_000), now)).toBe(false);
    expect(isStalePart("other.part", new Date(0), now)).toBe(false);
    expect(isStalePart(name(0), new Date(0), now)).toBe(false);
  });
});

describe("SQL text", () => {
  it("quotes names", () => {
    expect(quoteName("bookings")).toBe("`bookings`");
    expect(quoteName("we`ird")).toBe("`we``ird`");
  });

  it("knows generated columns from DEFAULT_GENERATED ones", () => {
    expect(isGeneratedColumn("STORED GENERATED")).toBe(true);
    expect(isGeneratedColumn("VIRTUAL GENERATED")).toBe(true);
    expect(isGeneratedColumn("PERSISTENT GENERATED")).toBe(true);
    expect(isGeneratedColumn("DEFAULT_GENERATED on update CURRENT_TIMESTAMP")).toBe(false);
    expect(isGeneratedColumn("auto_increment")).toBe(false);
    expect(isGeneratedColumn("")).toBe(false);
    expect(isGeneratedColumn(null)).toBe(false);
    expect(isGeneratedColumn(undefined)).toBe(false);
  });

  it("puts a table definition on one line", () => {
    expect(oneLine("CREATE TABLE `a` (\n  `id` int,\r\n  `b` text\n) ENGINE=InnoDB")).toBe("CREATE TABLE `a` ( `id` int, `b` text ) ENGINE=InnoDB");
  });

  it("builds one INSERT for many rows with the given escape", () => {
    const escape = (v: unknown) => (v === null ? "NULL" : typeof v === "number" ? String(v) : `'${String(v)}'`);
    expect(insertStatement("t", ["a", "b"], [[1, "x"], [2, null]], escape)).toBe("INSERT INTO `t` (`a`,`b`) VALUES (1,'x'),(2,NULL);");
  });
});

describe("manifest", () => {
  const m: Manifest = { database: "gharcare", createdAt: "2026-12-20T21:30:00.000Z", server: "8.4.3", tables: { a: 2, b: 0 } };

  it("header sets the session up; footer carries the manifest and an end mark", () => {
    const head = headerLines(m);
    expect(head[1]).toContain("database gharcare");
    expect(head).toContain("SET FOREIGN_KEY_CHECKS = 0;");
    expect(head).toContain("SET time_zone = '+00:00';");
    const foot = footerLines(m);
    expect(foot.at(-1)).toBe("-- end");
    expect(parseManifest(foot.at(-2) as string)).toEqual(m);
  });

  it("other or damaged lines are not a manifest", () => {
    expect(parseManifest("-- table a")).toBeNull();
    expect(parseManifest("-- manifest {not json")).toBeNull();
    expect(parseManifest("-- manifest null")).toBeNull();
    expect(parseManifest('-- manifest {"tables":null}')).toBeNull();
    expect(parseManifest('-- manifest {"database":"x"}')).toBeNull();
    expect(parseManifest('-- manifest {"tables":{"a":-1}}')).toBeNull();
    expect(parseManifest('-- manifest {"tables":{"a":1.5}}')).toBeNull();
  });
});

describe("restore", () => {
  it("collects statements line by line, skipping comments and blanks", () => {
    const c = statementCollector();
    const lines = ["-- header", "", "SET NAMES utf8mb4;", "CREATE TABLE `a` (", "  `id` int", ");", "INSERT INTO `a` VALUES (1);  "];
    const out = lines.map((l) => c.push(l)).filter(Boolean);
    expect(out).toEqual(["SET NAMES utf8mb4;", "CREATE TABLE `a` (\n  `id` int\n);", "INSERT INTO `a` VALUES (1);  "]);
    expect(c.rest()).toBe("");
  });

  it("a comment inside a statement stays part of it; a cut-off file leaves the rest", () => {
    const c = statementCollector();
    expect(c.push("INSERT INTO `a` VALUES")).toBeNull();
    expect(c.push("-- not a comment here")).toBeNull();
    expect(c.rest()).toBe("INSERT INTO `a` VALUES\n-- not a comment here");
  });

  it("lists tables whose counts differ, or that only one side has", () => {
    expect(countMismatches({ a: 1, b: 2 }, { a: 1, b: 2 })).toEqual([]);
    expect(countMismatches({ a: 1, b: 2, c: 3 }, { a: 1, b: 5, d: 0 })).toEqual([
      { table: "b", expected: 2, actual: 5 },
      { table: "c", expected: 3, actual: null },
      { table: "d", expected: null, actual: 0 },
    ]);
  });
});

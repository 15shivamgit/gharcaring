import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { PERMISSIONS } from "@/lib/auth/permissions";

/*
 * Discovery test (AC-T01, 09 §9, pattern from Kratavo's tests/admin-endpoints.test.ts): every export
 * of every lib/actions/admin-*.ts is `export const x = adminAction("<permission>", …)` (or a type).
 * A new admin action that skips the wrapper fails here. There are no app/api/admin routes yet;
 * when one is added, extend this test to them.
 */

const dir = path.resolve(import.meta.dirname);
const files = readdirSync(dir).filter((f) => /^admin-.*\.ts$/.test(f) && !f.endsWith(".test.ts"));
const apiAdmin = path.resolve(import.meta.dirname, "../../app/api/admin");

describe("admin server actions are all wrapped", () => {
  it("finds the admin action files", () => {
    expect(files.length).toBeGreaterThanOrEqual(7);
  });

  it.each(files)("%s", (file) => {
    const source = readFileSync(path.join(dir, file), "utf8");
    expect(source.startsWith('"use server";')).toBe(true);
    const exports = source.split("\n").filter((line) => line.startsWith("export "));
    expect(exports.length).toBeGreaterThan(0);
    for (const line of exports) {
      if (/^export type /.test(line)) continue;
      const wrapped = line.match(/^export const \w+ = adminAction\(\s*$/) ?? line.match(/^export const \w+ = adminAction\("([a-z_.]+)"/);
      expect(wrapped, `${file}: unwrapped export → ${line}`).not.toBeNull();
    }
    for (const [, permission] of source.matchAll(/adminAction\(\s*"([a-z_.]+)"/g)) expect(PERMISSIONS).toContain(permission);
    // Each wrapper names its permission (on the same line or the next).
    expect(source.match(/adminAction\(\s*"[a-z_.]+"/g)?.length).toBe(exports.filter((l) => !l.startsWith("export type ")).length);
  });

  it("no admin route handlers to cover yet", () => {
    expect(() => readdirSync(apiAdmin)).toThrow();
  });
});

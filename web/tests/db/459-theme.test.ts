import { existsSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { adminAuditLog, cmsSettings, files } from "@/lib/db/schema";
import { loadThemeForAdmin, readAppIconPng, readTheme } from "@/lib/data/theme";
import { mediaUsage } from "@/lib/data/cms";
import { saveTheme } from "@/lib/services/theme";
import { deleteMedia, uploadMedia } from "@/lib/services/media";
import { absolutePath } from "@/lib/files/storage";
import { AppError, type ErrorCode } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { createTestStaff, deleteTestUsers } from "./helpers";

// AC-T20 (09 §7.9 "How AC-T20 builds it"): the theme row — rights, checks, the lock, the audit,
// the app icon PNG kept on disk and replaced; the site's cached theme (CSS, colour, logo, icon).

const cache = vi.hoisted(() => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }));
vi.mock("next/cache", () => cache);
vi.mock("next/headers", () => ({ draftMode: async () => ({ isEnabled: false }) }));
const { getTheme } = await import("@/lib/cms/cached");

const db = requireDb();
const users: string[] = [];
const MIN = 60_000;
const ahead = (minutes: number) => new Date(Date.now() + minutes * MIN).toISOString();

let editor: Actor;
let drafter: Actor;
let agent: Actor;
let saved: (typeof cmsSettings.$inferSelect)[] = [];
let logo: string;
let picture: string;

async function expectCode(work: Promise<unknown>, code: ErrorCode, detail?: string) {
  const error = await work.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(AppError);
  expect((error as AppError).code).toBe(code);
  if (detail !== undefined) expect((error as AppError).message).toBe(detail);
}

/** A PNG header (signature + IHDR): enough for the server's checks. */
function png(side: number, extra = 0): Uint8Array {
  const be = (n: number) => [n >>> 24, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
  return Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, ...be(side), ...be(side), 8, 6, 0, 0, 0, ...new Array<number>(extra).fill(0)]);
}

function webp(width: number, height: number): Uint8Array {
  const [w, h] = [width - 1, height - 1];
  return Uint8Array.from([
    ...[..."RIFF"].map((c) => c.charCodeAt(0)),
    0, 0, 0, 0,
    ...[..."WEBPVP8X"].map((c) => c.charCodeAt(0)),
    10, 0, 0, 0,
    0, 0, 0, 0,
    w & 0xff, (w >> 8) & 0xff, (w >> 16) & 0xff,
    h & 0xff, (h >> 8) & 0xff, (h >> 16) & 0xff,
  ]);
}

const input = (extra: Record<string, unknown> = {}) => ({ preset: "teal", logoId: "", appIcon: null, festive: null, loaded: null, ...extra });
const loadedNow = async () => (await readTheme()).updatedAt?.toISOString() ?? null;
const iconFile = async (id: string) => (await db.select().from(files).where(eq(files.id, id)))[0];

beforeAll(async () => {
  editor = await createTestStaff("content_editor");
  agent = await createTestStaff("ops_agent", ["Begusarai"]);
  users.push(editor.userId, agent.userId);
  drafter = { ...editor, staff: { ...editor.staff!, permissions: editor.staff!.permissions.filter((p) => p !== "cms.publish") } };
  // The row is site-wide: keep it and put it back afterwards.
  saved = await db.select().from(cmsSettings).where(eq(cmsSettings.key, "theme"));
  await db.delete(cmsSettings).where(eq(cmsSettings.key, "theme"));
  logo = (await uploadMedia(editor, webp(256, 256), "Logo.webp")).id;
  picture = (await uploadMedia(editor, webp(600, 600), "Icon.webp")).id;
});

afterAll(async () => {
  await db.delete(cmsSettings).where(eq(cmsSettings.key, "theme"));
  if (saved.length) await db.insert(cmsSettings).values(saved);
  await deleteTestUsers(users);
  await closeDb();
});

describe("theme", () => {
  it("starts with today's look", async () => {
    await expectCode(loadThemeForAdmin(agent), "FORBIDDEN");
    expect(await loadThemeForAdmin(drafter)).toEqual({ theme: { preset: "navy", logoId: "", appIcon: null, festive: null }, loaded: null });
    expect(await getTheme()).toEqual({ preset: "navy", accent: null, css: "", color: "#123b69", logo: null, iconFileId: null, iconBackground: "#ffffff" });
    expect(cache.cacheTag).toHaveBeenCalledWith("cms:theme", "cms:media");
    expect(cache.cacheLife).toHaveBeenLastCalledWith({ stale: 300, revalidate: 3600, expire: 86_400 });
  });

  it("saving needs cms.publish and passes the checks", async () => {
    await expectCode(saveTheme(agent, input()), "FORBIDDEN");
    await expectCode(saveTheme(drafter, input()), "FORBIDDEN");
    await expectCode(saveTheme(editor, input({ preset: "pink" })), "VALIDATION");
    await expectCode(saveTheme(editor, input({ extra: 1 })), "VALIDATION");
    await expectCode(saveTheme(editor, input({ logoId: "01934567-0000-7000-8000-0000000000aa" })), "VALIDATION", "logoId");
    await expectCode(saveTheme(editor, input({ appIcon: { sourceId: "01934567-0000-7000-8000-0000000000aa", background: "#ffffff" } }), png(512)), "VALIDATION", "appIcon");
    await expectCode(saveTheme(editor, input({ appIcon: { sourceId: picture, background: "#ffffff" } })), "VALIDATION", "appIcon: no icon file");
    await expectCode(saveTheme(editor, input({ appIcon: { sourceId: picture, background: "#ffffff" } }), webp(512, 512)), "FILE_TYPE_NOT_ALLOWED");
    await expectCode(saveTheme(editor, input({ appIcon: { sourceId: picture, background: "#ffffff" } }), new Uint8Array()), "FILE_TYPE_NOT_ALLOWED");
    await expectCode(saveTheme(editor, input({ appIcon: { sourceId: picture, background: "#ffffff" } }), png(256)), "VALIDATION", "appIcon: 512 × 512");
    await expectCode(saveTheme(editor, input({ appIcon: { sourceId: picture, background: "#ffffff" } }), png(512, 500_001)), "FILE_TOO_LARGE");
    await expectCode(saveTheme(editor, input({ festive: { accent: "holi", startsAt: ahead(60), endsAt: ahead(30) } })), "VALIDATION", "festive.endsAt: window");
    await expectCode(saveTheme(editor, input({ loaded: new Date().toISOString() })), "CONTENT_CHANGED");
    expect(await readTheme()).toEqual({ theme: expect.objectContaining({ preset: "navy" }), updatedAt: null });
  });

  it("saves the preset, logo, icon and accent; the site follows; the lock and the audit", async () => {
    const first = await saveTheme(editor, input({ logoId: logo, appIcon: { sourceId: picture, background: "#112233" }, festive: { accent: "diwali", startsAt: null, endsAt: ahead(90) } }), png(512));
    expect(first.changed).toBe(true);
    const { theme } = await readTheme();
    expect(theme).toMatchObject({ preset: "teal", logoId: logo, appIcon: { sourceId: picture, background: "#112233" }, festive: { accent: "diwali", startsAt: null } });
    const fileId = theme.appIcon!.fileId;
    const file = await iconFile(fileId);
    expect(file).toMatchObject({ kind: "cms_media", mime: "image/png", path: `site-media/app-icon-${fileId}.png`, ownerId: editor.userId });
    expect(existsSync(absolutePath(file!.path))).toBe(true);
    expect((await readAppIconPng(fileId))!.byteLength).toBe(png(512).byteLength);
    expect(await readAppIconPng(logo)).toBeNull(); // a WebP media item isn't an icon
    expect(await readAppIconPng("01934567-0000-7000-8000-0000000000aa")).toBeNull();

    const audit = await db.select({ payload: adminAuditLog.payload }).from(adminAuditLog).where(and(eq(adminAuditLog.action, "cms.theme"), eq(adminAuditLog.adminId, editor.userId)));
    expect(audit).toEqual([{ payload: { before: null, after: theme } }]);

    const view = await getTheme();
    expect(view).toMatchObject({ preset: "teal", accent: "diwali", color: "#0a403c", logo: `/api/files/${logo}`, iconFileId: fileId, iconBackground: "#112233" });
    expect(view.css).toContain("--color-navy-700:#0a403c");
    expect(view.css).toContain("--color-orange-500:#f5a623");
    // Cached until the accent ends (~90 minutes away: capped at an hour).
    expect(cache.cacheLife).toHaveBeenLastCalledWith({ stale: 300, revalidate: 3600, expire: 86_400 });

    // The pictures count as used.
    const usage = await mediaUsage([logo, picture]);
    expect(usage.get(logo)).toEqual([{ kind: "setting", name: "theme", live: true }]);
    await expectCode(deleteMedia(editor, picture), "MEDIA_IN_USE");

    // The lock; the same values again change nothing.
    await expectCode(saveTheme(editor, input({ loaded: null })), "CONTENT_CHANGED");
    const same = await saveTheme(editor, input({ logoId: logo, appIcon: { sourceId: picture, background: "#000000" }, festive: { accent: "diwali", startsAt: null, endsAt: theme.festive!.endsAt }, loaded: first.updatedAt }));
    expect(same).toEqual({ updatedAt: first.updatedAt, changed: false });
    expect((await readTheme()).theme.appIcon!.background).toBe("#112233"); // kept with its PNG
  });

  it("a new icon replaces the old file; removing it deletes it; an accent that starts later", async () => {
    const before = (await readTheme()).theme.appIcon!;
    const oldPath = (await iconFile(before.fileId))!.path;
    await saveTheme(editor, input({ preset: "royal", appIcon: { sourceId: picture, background: "#ffffff" }, festive: { accent: "holi", startsAt: ahead(10), endsAt: ahead(120) }, loaded: await loadedNow() }), png(512));
    const next = (await readTheme()).theme.appIcon!;
    expect(next.fileId).not.toBe(before.fileId);
    expect(await iconFile(before.fileId)).toBeUndefined();
    expect(existsSync(absolutePath(oldPath))).toBe(false);
    const view = await getTheme();
    expect(view).toMatchObject({ preset: "royal", accent: null, logo: null, color: "#183280" });
    const revalidate = (cache.cacheLife.mock.calls.at(-1)![0] as { revalidate: number }).revalidate;
    expect(revalidate).toBeGreaterThan(540);
    expect(revalidate).toBeLessThanOrEqual(600);

    const nextPath = (await iconFile(next.fileId))!.path;
    await saveTheme(editor, input({ preset: "navy", loaded: await loadedNow() }));
    expect(await iconFile(next.fileId)).toBeUndefined();
    expect(existsSync(absolutePath(nextPath))).toBe(false);
    expect(await getTheme()).toMatchObject({ css: "", iconFileId: null, color: "#123b69" });
    expect((await mediaUsage([picture])).get(picture)).toEqual([]);
  });

  it("a refused save leaves no stray icon file", async () => {
    const count = async () => (await db.select({ id: files.id }).from(files).where(eq(files.ownerId, editor.userId))).length;
    const n = await count();
    await expectCode(saveTheme(editor, input({ appIcon: { sourceId: picture, background: "#ffffff" }, loaded: null }), png(512)), "CONTENT_CHANGED");
    expect(await count()).toBe(n);
  });
});

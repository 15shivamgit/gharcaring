import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { adminAuditLog, cmsBlocks, cmsBlockVersions, cmsPages, files, mediaAssets } from "@/lib/db/schema";
import { listBlockVersions, listMedia, listPageVersions, mediaUsage, readBlocks, readPage } from "@/lib/data/cms";
import { getFileForRead } from "@/lib/data/files";
import { publishBlocks, publishPage, restoreBlockVersion, restorePageVersion, saveBlockDraft, savePageDraft } from "@/lib/services/cms";
import { deleteMedia, updateMedia, uploadMedia } from "@/lib/services/media";
import { readStoredFile } from "@/lib/files/storage";
import { AppError, type ErrorCode } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { createTestStaff, createTestUser, deleteTestUsers } from "./helpers";

// AC-T09 (09 §7.3, §7.1): drafts stay private until published; publishing answers only its own
// page's cache tag; outside Draft Mode (every visitor) only published content is read; versions,
// restore and the optimistic lock; the media library with "used in" and delete blocked while used.

const preview = vi.hoisted(() => ({ on: false }));
const cache = vi.hoisted(() => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }));
vi.mock("next/cache", () => cache);
vi.mock("next/headers", () => ({ draftMode: async () => ({ isEnabled: preview.on }) }));
const { getBlocks, getCmsSettings, getPage } = await import("@/lib/cms/cached");

const db = requireDb();
const users: string[] = [];
const RAND = Math.random().toString(36).slice(2, 8);
const PAGE = `service:cms-${RAND}`;
const OTHER = `service:cms-${RAND}-b`;
const SLUG = `cms-${RAND}`;

let editor: Actor; // content editor: cms.edit + cms.publish
let agent: Actor; // ops agent: no CMS permissions
let customer: Actor;

async function expectCode(work: Promise<unknown>, code: ErrorCode) {
  const error = await work.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(AppError);
  expect((error as AppError).code).toBe(code);
}

const hero = (title: string, extra: Record<string, unknown> = {}) => ({ sort: 0, visible: true, data: { titleEn: title, titleHi: `${title} (हिंदी)`, ...extra } });

beforeAll(async () => {
  editor = await createTestStaff("content_editor");
  agent = await createTestStaff("ops_agent", ["Begusarai"]);
  customer = await createTestUser("customer");
  users.push(editor.userId, agent.userId, customer.userId);
});

afterAll(async () => {
  await deleteTestUsers(users);
  await closeDb();
});

describe("blocks: draft → publish", () => {
  let heroLoaded = "";

  it("a saved draft is not public; publishing makes it public and answers only its page's tag", async () => {
    const saved = await saveBlockDraft(editor, { page: PAGE, type: "hero", content: hero("Draft hero"), loaded: null });
    heroLoaded = saved.updatedAt;
    await saveBlockDraft(editor, { page: PAGE, type: "faq", content: { sort: 1, visible: false, data: { itemsEn: [] } }, loaded: null });
    await saveBlockDraft(editor, { page: OTHER, type: "hero", content: hero("Other page"), loaded: null });

    expect(await readBlocks(PAGE, { draft: false })).toEqual([]);
    expect((await readBlocks(PAGE, { draft: true })).map((b) => b.type)).toEqual(["hero"]); // hidden blocks aren't shown in preview either

    const published = await publishBlocks(editor, PAGE, " First version ");
    expect(published).toEqual({ count: 2, tag: `cms:${PAGE}` });
    const live = await readBlocks(PAGE, { draft: false });
    expect(live.map((b) => b.content.data.titleEn)).toEqual(["Draft hero"]);
    // The other page is untouched: still nothing public there.
    expect(await readBlocks(OTHER, { draft: false })).toEqual([]);

    const [row] = await db.select().from(cmsBlocks).where(and(eq(cmsBlocks.page, PAGE), eq(cmsBlocks.type, "hero")));
    expect(row).toMatchObject({ status: "published", published: hero("Draft hero") });
    expect(row!.publishedAt).not.toBeNull();
    const versions = await db.select().from(cmsBlockVersions).where(eq(cmsBlockVersions.blockId, row!.id));
    expect(versions).toHaveLength(1);
    expect(versions[0]).toMatchObject({ note: "First version", publishedBy: editor.userId });
    const [audit] = await db.select().from(adminAuditLog).where(and(eq(adminAuditLog.adminId, editor.userId), eq(adminAuditLog.action, "cms.publish")));
    expect(audit!.payload).toMatchObject({ page: PAGE, note: "First version" });
    expect((audit!.payload as { blocks: string[] }).blocks.sort()).toEqual(["faq", "hero"]);

    // Nothing left to publish.
    expect(await publishBlocks(editor, PAGE)).toEqual({ count: 0, tag: `cms:${PAGE}` });
    // The hero's updatedAt moved with the publish.
    heroLoaded = row!.updatedAt.toISOString();
  });

  it("every visitor (no Draft Mode) reads the published content; only Draft Mode shows the newer draft", async () => {
    const next = await saveBlockDraft(editor, { page: PAGE, type: "hero", content: hero("Newer draft", { imageId: "x" }), loaded: heroLoaded });
    heroLoaded = next.updatedAt;
    const [row] = await db.select({ status: cmsBlocks.status }).from(cmsBlocks).where(and(eq(cmsBlocks.page, PAGE), eq(cmsBlocks.type, "hero")));
    expect(row!.status).toBe("draft");

    preview.on = false;
    expect(await getBlocks(PAGE, "en")).toEqual([{ type: "hero", data: { title: "Draft hero" } }]);
    expect(await getBlocks(PAGE, "hi")).toEqual([{ type: "hero", data: { title: "Draft hero (हिंदी)" } }]);
    expect(await getBlocks(OTHER, "en")).toEqual([]);
    expect(cache.cacheTag).toHaveBeenCalledWith(`cms:${PAGE}`);
    expect(cache.cacheTag).toHaveBeenCalledWith(`cms:${OTHER}`);

    preview.on = true;
    expect(await getBlocks(PAGE, "en")).toEqual([{ type: "hero", data: { title: "Newer draft", imageId: "x" } }]);
    preview.on = false;
  });

  it("a stale editor can't overwrite a newer save (optimistic lock)", async () => {
    await expectCode(saveBlockDraft(editor, { page: PAGE, type: "hero", content: hero("Stale"), loaded: "2026-01-01T00:00:00.000Z" }), "CONTENT_CHANGED");
    await expectCode(saveBlockDraft(editor, { page: PAGE, type: "hero", content: hero("Stale"), loaded: null }), "CONTENT_CHANGED");
    await expectCode(saveBlockDraft(editor, { page: PAGE, type: "new_block", content: hero("Ghost"), loaded: heroLoaded }), "CONTENT_CHANGED");
    // Saving the live content again: nothing unpublished any more.
    const back = await saveBlockDraft(editor, { page: PAGE, type: "hero", content: hero("Draft hero"), loaded: heroLoaded });
    heroLoaded = back.updatedAt;
    const [row] = await db.select({ status: cmsBlocks.status }).from(cmsBlocks).where(eq(cmsBlocks.id, back.id));
    expect(row!.status).toBe("published");
  });

  it("versions: restore copies an old version into the draft; publish makes it live", async () => {
    await saveBlockDraft(editor, { page: PAGE, type: "hero", content: hero("Second"), loaded: heroLoaded });
    await publishBlocks(editor, PAGE, "second");
    const [row] = await db.select({ id: cmsBlocks.id }).from(cmsBlocks).where(and(eq(cmsBlocks.page, PAGE), eq(cmsBlocks.type, "hero")));
    const versions = await listBlockVersions(editor, row!.id);
    expect(versions.map((v) => v.note)).toEqual(["second", "First version"]);
    expect(versions[0]).toHaveProperty("by"); // the publisher's name (test staff have none)

    const restored = await restoreBlockVersion(editor, versions[1]!.id);
    expect(restored).toEqual({ page: PAGE });
    preview.on = true;
    expect(await getBlocks(PAGE, "en")).toEqual([{ type: "hero", data: { title: "Draft hero" } }]);
    preview.on = false;
    expect(await getBlocks(PAGE, "en")).toEqual([{ type: "hero", data: { title: "Second" } }]);
    await publishBlocks(editor, PAGE);
    expect(await getBlocks(PAGE, "en")).toEqual([{ type: "hero", data: { title: "Draft hero" } }]);
    // Restoring the version that is live leaves nothing to publish.
    await restoreBlockVersion(editor, versions[1]!.id);
    const [after] = await db.select({ status: cmsBlocks.status }).from(cmsBlocks).where(eq(cmsBlocks.id, row!.id));
    expect(after!.status).toBe("published");
    expect(await db.select().from(adminAuditLog).where(and(eq(adminAuditLog.adminId, editor.userId), eq(adminAuditLog.action, "cms.restore")))).toHaveLength(2);
  });
});

describe("content pages", () => {
  it("draft, publish (its own tag), versions, restore; archived pages are gone", async () => {
    const content = { titleEn: "Refunds", titleHi: "रिफ़ंड", bodyEn: "# Rules", bodyHi: "# नियम", seoTitleEn: "Refund policy" };
    const first = await savePageDraft(editor, { slug: SLUG, type: "legal", content, loaded: null });
    expect(await readPage(SLUG, { draft: false })).toBeNull();
    preview.on = false;
    expect(await getPage(SLUG, "en")).toBeNull();
    expect(cache.cacheTag).toHaveBeenCalledWith(`cms:page:${SLUG}`);
    preview.on = true;
    expect(await getPage(SLUG, "hi")).toMatchObject({ title: "रिफ़ंड", body: "# नियम", seoTitle: "Refund policy", seoDescription: null, publishedAt: null });
    preview.on = false;

    // A custom page: the page list (sitemap, static params) changes too.
    expect(await publishPage(editor, SLUG, "v1")).toEqual({ count: 1, tag: `cms:page:${SLUG}`, also: ["cms:pages"] });
    expect(await publishPage(editor, SLUG)).toEqual({ count: 0, tag: `cms:page:${SLUG}` });
    const live = await getPage(SLUG, "en");
    expect(live).toMatchObject({ slug: SLUG, type: "legal", title: "Refunds" });
    expect(live!.publishedAt).toBeInstanceOf(Date);

    const [row] = await db.select().from(cmsPages).where(eq(cmsPages.slug, SLUG));
    await expectCode(savePageDraft(editor, { slug: SLUG, type: "legal", content, loaded: first.updatedAt }), "CONTENT_CHANGED");
    await savePageDraft(editor, { slug: SLUG, type: "legal", content: { ...content, titleEn: "Refunds v2" }, loaded: row!.updatedAt.toISOString() });
    expect((await getPage(SLUG, "en"))!.title).toBe("Refunds");
    await publishPage(editor, SLUG, "v2");
    expect((await getPage(SLUG, "en"))!.title).toBe("Refunds v2");

    const versions = await listPageVersions(editor, row!.id);
    expect(versions.map((v) => v.note)).toEqual(["v2", "v1"]);
    expect(await restorePageVersion(editor, versions[1]!.id)).toEqual({ slug: SLUG });
    preview.on = true;
    expect((await getPage(SLUG, "en"))!.title).toBe("Refunds");
    preview.on = false;
    await restorePageVersion(editor, versions[0]!.id);
    const [same] = await db.select({ status: cmsPages.status }).from(cmsPages).where(eq(cmsPages.slug, SLUG));
    expect(same!.status).toBe("published");

    await db.update(cmsPages).set({ status: "archived" }).where(eq(cmsPages.slug, SLUG));
    expect(await readPage(SLUG, { draft: false })).toBeNull();
    expect(await readPage(SLUG, { draft: true })).toBeNull();
    await expectCode(publishPage(editor, `${SLUG}-none`), "NOT_FOUND");
    expect(await getCmsSettings()).toEqual(expect.any(Object));
  });
});

describe("permissions and input", () => {
  it("only staff with the CMS permissions can save, publish, restore or list", async () => {
    const draft = { page: PAGE, type: "hero", content: hero("Nope"), loaded: null };
    for (const who of [agent, customer]) {
      await expectCode(saveBlockDraft(who, draft), "FORBIDDEN");
      await expectCode(publishBlocks(who, PAGE), "FORBIDDEN");
      await expectCode(restoreBlockVersion(who, "0193a5b2-7c1d-7e00-8000-000000000001"), "FORBIDDEN");
      await expectCode(savePageDraft(who, { slug: SLUG, type: "info", content: { titleEn: "x", titleHi: "", bodyEn: "x", bodyHi: "" }, loaded: null }), "FORBIDDEN");
      await expectCode(publishPage(who, SLUG), "FORBIDDEN");
      await expectCode(restorePageVersion(who, "0193a5b2-7c1d-7e00-8000-000000000001"), "FORBIDDEN");
      await expectCode(listBlockVersions(who, "x"), "FORBIDDEN");
      await expectCode(listPageVersions(who, "x"), "FORBIDDEN");
      await expectCode(listMedia(who), "FORBIDDEN");
      await expectCode(uploadMedia(who, webp(10, 10), "x"), "FORBIDDEN");
      await expectCode(updateMedia(who, "0193a5b2-7c1d-7e00-8000-000000000001", { name: "x", altEn: "", altHi: "" }), "FORBIDDEN");
      await expectCode(deleteMedia(who, "0193a5b2-7c1d-7e00-8000-000000000001"), "FORBIDDEN");
    }
  });

  it("bad pages, ids and drafts are refused", async () => {
    await expectCode(saveBlockDraft(editor, { page: "about", type: "hero", content: hero("x"), loaded: null }), "VALIDATION");
    await expectCode(publishBlocks(editor, "about"), "NOT_FOUND");
    await expectCode(publishBlocks(editor, PAGE, "x".repeat(201)), "VALIDATION");
    await expectCode(publishPage(editor, "Bad Slug"), "NOT_FOUND");
    await expectCode(restoreBlockVersion(editor, "nope"), "NOT_FOUND");
    await expectCode(restoreBlockVersion(editor, "0193a5b2-7c1d-7e00-8000-000000000001"), "NOT_FOUND");
    await expectCode(restorePageVersion(editor, "nope"), "NOT_FOUND");
    await expectCode(restorePageVersion(editor, "0193a5b2-7c1d-7e00-8000-000000000001"), "NOT_FOUND");
  });
});

// ── Media library ────────────────────────────────────────────────────────────

/** A WebP (VP8X header) of the given size: enough for type and dimension checks. */
function webp(width: number, height: number, padding = 0): Uint8Array {
  const w = width - 1;
  const h = height - 1;
  const header = [..."RIFF"].map((c) => c.charCodeAt(0));
  return Uint8Array.from([
    ...header,
    0, 0, 0, 0,
    ...[..."WEBPVP8X"].map((c) => c.charCodeAt(0)),
    10, 0, 0, 0,
    0, 0, 0, 0,
    w & 0xff, (w >> 8) & 0xff, (w >> 16) & 0xff,
    h & 0xff, (h >> 8) & 0xff, (h >> 16) & 0xff,
    ...new Array<number>(padding).fill(0),
  ]);
}

describe("media library", () => {
  it("upload → listed with size; signed-out visitors can read it; alt texts; delete blocked while used", async () => {
    const uploaded = await uploadMedia(editor, webp(1600, 900, 100), "  Living   room AC.webp ");
    expect(uploaded).toMatchObject({ width: 1600, height: 900 });
    const id = uploaded.id;
    const [file] = await db.select().from(files).where(eq(files.id, id));
    expect(file).toMatchObject({ kind: "cms_media", mime: "image/webp", path: `site-media/${id}.webp`, ownerId: editor.userId });
    expect(await readStoredFile(file!.path)).not.toBeNull();
    // Public kind: /api/files/{id} serves it without a session.
    expect((await getFileForRead(null, id)).id).toBe(id);

    let [item] = (await listMedia(editor, { q: "living room" })).filter((m) => m.id === id);
    expect(item).toMatchObject({ name: "Living room AC", width: 1600, height: 900, altEn: "", uses: [] });
    expect(await listMedia(editor, { q: `no-such-${RAND}` })).toEqual([]);
    expect((await listMedia(editor, { q: "100%_" })).some((m) => m.id === id)).toBe(false);

    await updateMedia(editor, id, { name: "Hero AC", altEn: "Technician fixing an AC", altHi: "एसी ठीक करता टेक्नीशियन" });
    [item] = (await listMedia(editor, { q: "Technician fixing" })).filter((m) => m.id === id);
    expect(item).toMatchObject({ name: "Hero AC", altHi: "एसी ठीक करता टेक्नीशियन" });

    // Used in a draft only → can't delete.
    const [heroRow] = await db.select().from(cmsBlocks).where(and(eq(cmsBlocks.page, PAGE), eq(cmsBlocks.type, "hero")));
    const withImage = await saveBlockDraft(editor, { page: PAGE, type: "hero", content: hero("With image", { imageId: id }), loaded: heroRow!.updatedAt.toISOString() });
    expect((await mediaUsage([id])).get(id)).toEqual([{ kind: "block", name: `${PAGE} · hero`, live: false }]);
    await expectCode(deleteMedia(editor, id), "MEDIA_IN_USE");
    // Published, then removed from the draft → still live, still can't delete.
    await publishBlocks(editor, PAGE);
    const [published] = await db.select({ updatedAt: cmsBlocks.updatedAt }).from(cmsBlocks).where(eq(cmsBlocks.id, withImage.id));
    const without = await saveBlockDraft(editor, { page: PAGE, type: "hero", content: hero("No image"), loaded: published!.updatedAt.toISOString() });
    [item] = (await listMedia(editor)).filter((m) => m.id === id);
    expect(item!.uses).toEqual([{ kind: "block", name: `${PAGE} · hero`, live: true }]);
    await expectCode(deleteMedia(editor, id), "MEDIA_IN_USE");
    // Live without it → it can go; the file goes too.
    await publishBlocks(editor, PAGE);
    expect(without.id).toBe(withImage.id);
    await deleteMedia(editor, id);
    expect(await db.select().from(mediaAssets).where(eq(mediaAssets.fileId, id))).toEqual([]);
    expect(await db.select().from(files).where(eq(files.id, id))).toEqual([]);
    expect(await readStoredFile(file!.path)).toBeNull();
    await expectCode(deleteMedia(editor, id), "NOT_FOUND");
    await expectCode(updateMedia(editor, id, { name: "x", altEn: "", altHi: "" }), "NOT_FOUND");

    const actions = (await db.select({ action: adminAuditLog.action }).from(adminAuditLog).where(eq(adminAuditLog.adminId, editor.userId))).map((a) => a.action);
    expect(actions).toEqual(expect.arrayContaining(["media.upload", "media.update", "media.delete"]));
  });

  it("refuses empty, oversized, unknown and too-wide images, and bad ids or details", async () => {
    await expectCode(uploadMedia(editor, new Uint8Array(), "x"), "VALIDATION");
    await expectCode(uploadMedia(editor, webp(10, 10, 300_000), "x"), "FILE_TOO_LARGE");
    await expectCode(uploadMedia(editor, Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]), "x"), "FILE_TYPE_NOT_ALLOWED");
    await expectCode(uploadMedia(editor, Uint8Array.from([0xff, 0xd8, 0xff, 0xd9, 0, 0]), "x"), "FILE_TYPE_NOT_ALLOWED");
    await expectCode(uploadMedia(editor, webp(1601, 900), "x"), "FILE_TOO_LARGE");
    await expectCode(uploadMedia(editor, webp(900, 2000), "x"), "FILE_TOO_LARGE");
    await expectCode(updateMedia(editor, "nope", { name: "x", altEn: "", altHi: "" }), "NOT_FOUND");
    await expectCode(deleteMedia(editor, "nope"), "NOT_FOUND");
    const small = await uploadMedia(editor, webp(20, 10), null);
    const [row] = await db.select({ name: mediaAssets.name }).from(mediaAssets).where(eq(mediaAssets.fileId, small.id));
    expect(row!.name).toBe("image");
    await expectCode(updateMedia(editor, small.id, { name: " ", altEn: "", altHi: "" }), "VALIDATION");
    await deleteMedia(editor, small.id);
  });
});

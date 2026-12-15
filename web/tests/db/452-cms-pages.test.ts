import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { and, eq, inArray } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { adminAuditLog, cmsPages, cmsPageVersions, cmsSettings, profiles } from "@/lib/db/schema";
import { listPagesForAdmin, listPageVersions, readPageForEditor, readPublishedPageSlugs } from "@/lib/data/cms";
import { createPage, publishDuePages, publishPage, savePageDraft, schedulePagePublish, unschedulePagePublish } from "@/lib/services/cms";
import { acceptConsent, currentVersionFor } from "@/lib/services/consent";
import { FIXED_PAGES } from "@/lib/cms/pages";
import { CONSENT_SETTINGS_KEY, CONSENT_VERSION, consentVersionAt, pagesToAccept, parseConsentState } from "@/lib/legal/consent";
import { AppError, type ErrorCode } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { NO_CHOICES } from "@/lib/privacy/message-choices";
import { createTestMechanic, createTestStaff, createTestUser, deleteTestUsers } from "./helpers";

// AC-T11 (09 §7.3 "How AC-T11 builds it"): custom pages can't take a fixed page's or an app
// route's slug; a publish needs both languages; "Requires users to re-accept" on a legal page adds
// a consent version (partner terms: partners only) that users accept from the sheet; a scheduled
// publish goes out from the cron in the scheduler's name, or is dropped with a reason.
// The fixed pages and the consent row are global: whatever the database had is put back after.

const cache = vi.hoisted(() => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }));
vi.mock("next/cache", () => cache);
vi.mock("next/headers", () => ({ draftMode: async () => ({ isEnabled: false }) }));
const { getConsentState, getPublishedPageSlugs } = await import("@/lib/cms/cached");

const db = requireDb();
const users: string[] = [];
const RAND = Math.random().toString(36).slice(2, 8);
const CUSTOM = `team-${RAND}`;
const BARE = `bare-${RAND}`;
const TERMS = `rules-${RAND}`; // a custom legal page
const FIXED = FIXED_PAGES.map((p) => p.slug);
const HOUR = 60 * 60 * 1000;

let editor: Actor & { phone: string };
let agent: Actor;
let customer: Actor;
let partner: Actor;
let saved: { pages: (typeof cmsPages.$inferSelect)[]; versions: (typeof cmsPageVersions.$inferSelect)[]; consent: (typeof cmsSettings.$inferSelect)[] };

async function expectCode(work: Promise<unknown>, code: ErrorCode, detail?: string) {
  const error = await work.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(AppError);
  expect((error as AppError).code).toBe(code);
  if (detail !== undefined) expect((error as AppError).message).toBe(detail);
}

const full = (title: string) => ({ titleEn: title, titleHi: `${title} (हिंदी)`, bodyEn: `About ${title}.`, bodyHi: `${title} के बारे में।` });

async function clearGlobal() {
  const ids = (await db.select({ id: cmsPages.id }).from(cmsPages).where(inArray(cmsPages.slug, FIXED))).map((p) => p.id);
  if (ids.length) {
    await db.delete(cmsPageVersions).where(inArray(cmsPageVersions.pageId, ids));
    await db.delete(cmsPages).where(inArray(cmsPages.id, ids));
  }
  await db.delete(cmsSettings).where(eq(cmsSettings.key, CONSENT_SETTINGS_KEY));
}

const pageRow = async (slug: string) => (await db.select().from(cmsPages).where(eq(cmsPages.slug, slug)))[0]!;
const loadedOf = async (slug: string) => (await pageRow(slug)).updatedAt.toISOString();
const consentState = async () => parseConsentState((await db.select().from(cmsSettings).where(eq(cmsSettings.key, CONSENT_SETTINGS_KEY)))[0]?.value);
const auditOf = async (action: string, adminId: string) =>
  db
    .select({ payload: adminAuditLog.payload })
    .from(adminAuditLog)
    .where(and(eq(adminAuditLog.adminId, adminId), eq(adminAuditLog.action, action)));

beforeAll(async () => {
  editor = await createTestStaff("content_editor");
  agent = await createTestStaff("ops_agent", ["Begusarai"]);
  customer = await createTestUser("customer");
  partner = await createTestMechanic();
  users.push(editor.userId, agent.userId, customer.userId, partner.userId);
  await db.update(profiles).set({ fullName: "Page Editor" }).where(eq(profiles.id, editor.userId));
  const pages = await db.select().from(cmsPages).where(inArray(cmsPages.slug, FIXED));
  saved = {
    pages,
    versions: pages.length ? await db.select().from(cmsPageVersions).where(inArray(cmsPageVersions.pageId, pages.map((p) => p.id))) : [],
    consent: await db.select().from(cmsSettings).where(eq(cmsSettings.key, CONSENT_SETTINGS_KEY)),
  };
  await clearGlobal();
});

afterAll(async () => {
  await clearGlobal();
  if (saved.pages.length) await db.insert(cmsPages).values(saved.pages);
  if (saved.versions.length) await db.insert(cmsPageVersions).values(saved.versions);
  if (saved.consent.length) await db.insert(cmsSettings).values(saved.consent);
  await deleteTestUsers(users);
  await closeDb();
});

describe("new pages", () => {
  it("refuses app routes, fixed pages and taken slugs; fixed pages keep their type; a publish needs both languages", async () => {
    for (const slug of ["admin", "login", "privacy", "partner-terms"]) await expectCode(createPage(editor, { slug, type: "info", titleEn: "X" }), "SLUG_TAKEN");
    await expectCode(createPage(editor, { slug: "Bad slug", type: "info", titleEn: "X" }), "VALIDATION");
    await expectCode(createPage(editor, { slug: CUSTOM, type: "info", titleEn: " " }), "VALIDATION");
    expect(await createPage(editor, { slug: ` ${CUSTOM.toUpperCase()} `, type: "info", titleEn: "Our team" })).toEqual({ slug: CUSTOM });
    await expectCode(createPage(editor, { slug: CUSTOM, type: "legal", titleEn: "Again" }), "SLUG_TAKEN");
    expect(await createPage(editor, { slug: BARE, type: "info", titleEn: "Bare" })).toEqual({ slug: BARE });
    expect((await pageRow(CUSTOM)).draft).toEqual({ titleEn: "Our team", titleHi: "", bodyEn: "", bodyHi: "" });

    await expectCode(savePageDraft(editor, { slug: "privacy", type: "info", content: full("Privacy"), loaded: null }), "VALIDATION");
    await expectCode(savePageDraft(editor, { slug: "track", type: "info", content: full("Track"), loaded: null }), "SLUG_TAKEN");
    await expectCode(publishPage(editor, CUSTOM), "CONTENT_INCOMPLETE", "titleHi,bodyEn,bodyHi");
    await savePageDraft(editor, { slug: CUSTOM, type: "info", content: { ...full("Our team"), seoTitleEn: "x".repeat(61) }, loaded: await loadedOf(CUSTOM) });
    await expectCode(publishPage(editor, CUSTOM), "CONTENT_INCOMPLETE", "seoTitleEn");
    await savePageDraft(editor, { slug: CUSTOM, type: "info", content: full("Our team"), loaded: await loadedOf(CUSTOM) });
    await expectCode(publishPage(editor, CUSTOM, undefined, { reconsent: true }), "VALIDATION", "reconsent");
    expect(await publishPage(editor, CUSTOM, "first")).toEqual({ count: 1, tag: `cms:page:${CUSTOM}`, also: ["cms:pages"] });
    expect(await consentState()).toEqual({ bumps: [] });
  });

  it("lists pages for the editor and the live custom slugs for the public", async () => {
    const rows = await listPagesForAdmin(editor);
    expect(rows.find((r) => r.slug === CUSTOM)).toMatchObject({ type: "info", titleEn: "Our team", status: "published", publishAt: null });
    expect(rows.find((r) => r.slug === BARE)).toMatchObject({ titleEn: "Bare", status: "draft", publishedAt: null });
    const live = await readPublishedPageSlugs();
    expect(live).toContain(CUSTOM);
    expect(live).not.toContain(BARE);
    expect(await getPublishedPageSlugs()).toContain(CUSTOM);
    expect(cache.cacheTag).toHaveBeenCalledWith("cms:pages");
    expect(await readPageForEditor(editor, `${CUSTOM}-none`)).toBeNull();
  });
});

describe("re-consent", () => {
  it("a legal publish with re-accept adds a version; partner terms ask partners only; versions never repeat", async () => {
    const t0 = new Date(Date.now() + 60_000);
    const v1 = consentVersionAt(t0);
    expect(await currentVersionFor("customer")).toBe(CONSENT_VERSION);

    await savePageDraft(editor, { slug: "privacy", type: "legal", content: full("Privacy"), loaded: null });
    expect(await publishPage(editor, "privacy", "new data rules", { reconsent: true, now: t0 })).toEqual({ count: 1, tag: "cms:page:privacy", also: ["cms:consent"] });
    expect(await consentState()).toEqual({ bumps: [{ version: v1, slug: "privacy", partnersOnly: false }] });
    const privacy = await pageRow("privacy");
    expect(privacy.requiresReconsent).toBe(true);
    expect((await listPageVersions(editor, privacy.id)).map((v) => [v.note, v.reconsent])).toEqual([["new data rules", true]]);

    // The same second: the partner terms' version is one second later.
    await savePageDraft(editor, { slug: "partner-terms", type: "legal", content: full("Partner terms"), loaded: null });
    const terms = await publishPage(editor, "partner-terms", undefined, { reconsent: true, now: t0 });
    expect(terms.also).toEqual(["cms:consent"]);
    const v2 = consentVersionAt(new Date(t0.getTime() + 1000));
    const state = await consentState();
    expect(state.bumps.at(-1)).toEqual({ version: v2, slug: "partner-terms", partnersOnly: true });
    expect(await currentVersionFor("customer")).toBe(v1);
    expect(await currentVersionFor("partner")).toBe(v2);
    expect(pagesToAccept(state, "customer", CONSENT_VERSION)).toEqual(["privacy"]);
    expect(pagesToAccept(state, "partner", CONSENT_VERSION)).toEqual(["partner-terms", "privacy"]);

    // A legal publish without re-accept changes nothing for users.
    await savePageDraft(editor, { slug: "privacy", type: "legal", content: full("Privacy v2"), loaded: await loadedOf("privacy") });
    expect(await publishPage(editor, "privacy", "typo")).toEqual({ count: 1, tag: "cms:page:privacy" });
    expect((await pageRow("privacy")).requiresReconsent).toBe(false);
    expect((await consentState()).bumps).toHaveLength(2);

    expect(await acceptConsent(customer, NO_CHOICES)).toEqual({ version: v1 });
    expect(await acceptConsent(partner, NO_CHOICES)).toEqual({ version: v2 });
    const accepted = await db.select({ id: profiles.id, version: profiles.consentVersion, at: profiles.consentAt }).from(profiles).where(inArray(profiles.id, [customer.userId, partner.userId]));
    expect(Object.fromEntries(accepted.map((p) => [p.id, p.version]))).toEqual({ [customer.userId]: v1, [partner.userId]: v2 });
    expect(accepted.every((p) => p.at instanceof Date)).toBe(true);
    expect(pagesToAccept(state, "customer", v1)).toBeNull();

    expect(await getConsentState()).toEqual(state);
    expect(cache.cacheTag).toHaveBeenCalledWith("cms:consent");
    expect((await auditOf("cms.publish", editor.userId)).map((a) => (a.payload as { reconsent: boolean }).reconsent)).toEqual(expect.arrayContaining([true, false]));
  });
});

describe("scheduled publish", () => {
  it("only a future time, for a page that passes the checks", async () => {
    const now = new Date();
    const at = (ms: number) => new Date(now.getTime() + ms).toISOString();
    await expectCode(schedulePagePublish(editor, { slug: CUSTOM, at: at(-HOUR), reconsent: false }, { now }), "VALIDATION", "at");
    await expectCode(schedulePagePublish(editor, { slug: CUSTOM, at: at(367 * 24 * HOUR), reconsent: false }, { now }), "VALIDATION", "at");
    await expectCode(schedulePagePublish(editor, { slug: CUSTOM, at: "tomorrow", reconsent: false }, { now }), "VALIDATION");
    await expectCode(schedulePagePublish(editor, { slug: `${CUSTOM}-none`, at: at(HOUR), reconsent: false }, { now }), "NOT_FOUND");
    await expectCode(schedulePagePublish(editor, { slug: CUSTOM, at: at(HOUR), reconsent: true }, { now }), "VALIDATION", "reconsent");
    await expectCode(schedulePagePublish(editor, { slug: BARE, at: at(HOUR), reconsent: false }, { now }), "CONTENT_INCOMPLETE", "titleHi,bodyEn,bodyHi");
    await expectCode(unschedulePagePublish(editor, "Bad slug"), "NOT_FOUND");
    await expectCode(unschedulePagePublish(editor, `${CUSTOM}-none`), "NOT_FOUND");
    expect(await unschedulePagePublish(editor, CUSTOM)).toEqual({ slug: CUSTOM }); // nothing scheduled

    const loaded = await loadedOf(CUSTOM);
    expect(await schedulePagePublish(editor, { slug: CUSTOM, at: at(HOUR), note: " launch ", reconsent: false }, { now })).toEqual({ slug: CUSTOM, at: new Date(at(HOUR)) });
    expect(await readPageForEditor(editor, CUSTOM)).toMatchObject({ publishAt: new Date(at(HOUR)), scheduledNote: "launch", scheduledBy: "Page Editor", requiresReconsent: false });
    expect(await loadedOf(CUSTOM)).toBe(loaded); // the editor's lock still holds
    expect(await unschedulePagePublish(editor, CUSTOM)).toEqual({ slug: CUSTOM });
    expect(await readPageForEditor(editor, CUSTOM)).toMatchObject({ publishAt: null, scheduledNote: null, scheduledBy: null });
    expect((await auditOf("cms.schedule", editor.userId)).length).toBe(1);
    expect((await auditOf("cms.unschedule", editor.userId)).length).toBe(1);
  });

  it("the cron publishes due pages in the scheduler's name, skips unchanged ones and drops broken ones", async () => {
    const now = new Date();
    const at = (ms: number) => new Date(now.getTime() + ms).toISOString();
    const later = new Date(now.getTime() + 2 * HOUR);

    // A changed draft, scheduled: nothing before its time, then published once.
    await savePageDraft(editor, { slug: CUSTOM, type: "info", content: full("Our team v2"), loaded: await loadedOf(CUSTOM) });
    await schedulePagePublish(editor, { slug: CUSTOM, at: at(HOUR), note: "launch", reconsent: false }, { now });
    expect(await publishDuePages({ now })).toEqual({ published: 0, tags: [] });
    expect(await publishDuePages({ now: later })).toEqual({ published: 1, tags: [`cms:page:${CUSTOM}`, "cms:pages"] });
    const row = await pageRow(CUSTOM);
    expect(row).toMatchObject({ status: "published", publishAt: null, scheduledBy: null, scheduledNote: null });
    expect(row.published).toEqual(full("Our team v2"));
    const [version] = await listPageVersions(editor, row.id);
    expect(version).toMatchObject({ note: "launch", reconsent: false, by: "Page Editor" });
    expect((await auditOf("cms.publish", editor.userId)).some((a) => (a.payload as { scheduled?: boolean; slug: string }).scheduled && (a.payload as { slug: string }).slug === CUSTOM)).toBe(true);
    expect(await publishDuePages({ now: later })).toEqual({ published: 0, tags: [] });

    // Unchanged since the last publish: the schedule is just cleared.
    await schedulePagePublish(editor, { slug: CUSTOM, at: at(HOUR), reconsent: false }, { now });
    expect(await publishDuePages({ now: later })).toEqual({ published: 0, tags: [] });
    expect((await pageRow(CUSTOM)).publishAt).toBeNull();
    expect(await listPageVersions(editor, row.id)).toHaveLength(2);

    // Broken after scheduling (drafts may be empty): dropped, with the reason in the audit log.
    await schedulePagePublish(editor, { slug: CUSTOM, at: at(HOUR), reconsent: false }, { now });
    await savePageDraft(editor, { slug: CUSTOM, type: "info", content: { ...full("Our team v3"), bodyHi: "" }, loaded: await loadedOf(CUSTOM) });
    expect(await publishDuePages({ now: later })).toEqual({ published: 0, tags: [] });
    expect(await pageRow(CUSTOM)).toMatchObject({ publishAt: null, status: "draft" });
    expect((await auditOf("cms.schedule_failed", editor.userId)).map((a) => a.payload)).toEqual([{ slug: CUSTOM, scheduled: true, problems: ["bodyHi"] }]);

    // A time set outside the editor (nobody to publish it as) is cleared.
    await db.update(cmsPages).set({ publishAt: now }).where(eq(cmsPages.slug, BARE));
    expect(await publishDuePages({ now: later })).toEqual({ published: 0, tags: [] });
    expect((await pageRow(BARE)).publishAt).toBeNull();

    // A legal page re-published with re-accept and no change in its text still asks again.
    const before = (await consentState()).bumps.length;
    await schedulePagePublish(editor, { slug: "privacy", at: at(HOUR), reconsent: true }, { now });
    expect(await publishDuePages({ now: later })).toEqual({ published: 1, tags: ["cms:page:privacy", "cms:consent"] });
    const after = await consentState();
    expect(after.bumps).toHaveLength(before + 1);
    expect(after.bumps.at(-1)).toMatchObject({ slug: "privacy", partnersOnly: false });
    expect(await currentVersionFor("customer")).toBe(after.bumps.at(-1)!.version);

    // A custom legal page can ask for re-accept too (customers and partners).
    await createPage(editor, { slug: TERMS, type: "legal", titleEn: "House rules" });
    await savePageDraft(editor, { slug: TERMS, type: "legal", content: full("House rules"), loaded: await loadedOf(TERMS) });
    await schedulePagePublish(editor, { slug: TERMS, at: at(HOUR), reconsent: true }, { now });
    expect((await publishDuePages({ now: later })).tags).toEqual([`cms:page:${TERMS}`, "cms:pages", "cms:consent"]);
    expect((await consentState()).bumps.at(-1)).toMatchObject({ slug: TERMS, partnersOnly: false });
  });
});

describe("permissions", () => {
  it("only content staff edit pages; only customers and partners accept", async () => {
    for (const who of [agent, customer]) {
      await expectCode(createPage(who, { slug: `${CUSTOM}-x`, type: "info", titleEn: "X" }), "FORBIDDEN");
      await expectCode(schedulePagePublish(who, { slug: CUSTOM, at: new Date(Date.now() + HOUR).toISOString(), reconsent: false }), "FORBIDDEN");
      await expectCode(unschedulePagePublish(who, CUSTOM), "FORBIDDEN");
      await expectCode(listPagesForAdmin(who), "FORBIDDEN");
      await expectCode(readPageForEditor(who, CUSTOM), "FORBIDDEN");
    }
    await expectCode(acceptConsent(agent, NO_CHOICES), "FORBIDDEN");
    await expectCode(acceptConsent(editor, NO_CHOICES), "FORBIDDEN");
  });
});

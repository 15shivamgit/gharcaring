import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { adminAuditLog, cmsPages, cmsPageVersions } from "@/lib/db/schema";
import { listPageVersions } from "@/lib/data/cms";
import { getAllSettings } from "@/lib/data/settings";
import { readTokenValues } from "@/lib/data/token-values";
import { renderTemplate } from "@/lib/cms/tokens";
import { pagesAttention, pagesNeedingAttention } from "@/lib/cms/attention";
import { createPage, markLegalReviewed, publishDuePages, publishPage, savePageDraft, schedulePagePublish } from "@/lib/services/cms";
import { saveSettings } from "@/lib/services/settings";
import { AppError, type ErrorCode } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { createTestStaff, createTestUser, deleteTestUsers } from "./helpers";

// AC-T24 (09 §7.8 "How AC-T24 builds it"): a page with an [OWNER: …] placeholder or a broken token
// can't be published or scheduled, and the cron drops it; only a super_admin on a server with
// CMS_ALLOW_PLACEHOLDERS=on may publish placeholders anyway. Token values come from Settings now.
// Legal versions record who reviewed them. Only this file's custom pages are touched.

vi.mock("next/cache", () => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }));

const db = requireDb();
const users: string[] = [];
const RAND = Math.random().toString(36).slice(2, 8);
const LEGAL = `rules-${RAND}`;
const INFO = `about-us-${RAND}`;
const HOUR = 60 * 60 * 1000;

let editor: Actor;
let owner: Actor;
let agent: Actor;
let admin: Actor;

async function expectCode(work: Promise<unknown>, code: ErrorCode, detail?: string) {
  const error = await work.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(AppError);
  expect((error as AppError).code).toBe(code);
  if (detail !== undefined) expect((error as AppError).message).toBe(detail);
}

const full = (title: string, bodyEn = `About ${title}.`, bodyHi = `${title} के बारे में।`) => ({ titleEn: title, titleHi: `${title} (हिंदी)`, bodyEn, bodyHi });
const loadedOf = async (slug: string) => (await pageRow(slug)).updatedAt.toISOString();
const pageRow = async (slug: string) => (await db.select().from(cmsPages).where(eq(cmsPages.slug, slug)))[0]!;
const save = async (slug: string, type: "info" | "legal", content: ReturnType<typeof full>) => savePageDraft(editor, { slug, type, content, loaded: await loadedOf(slug) });
const auditOf = async (action: string, adminId: string) =>
  (
    await db
      .select({ payload: adminAuditLog.payload })
      .from(adminAuditLog)
      .where(and(eq(adminAuditLog.adminId, adminId), eq(adminAuditLog.action, action)))
  ).map((a) => a.payload);

beforeAll(async () => {
  editor = await createTestStaff("content_editor");
  owner = await createTestStaff("super_admin");
  agent = await createTestStaff("ops_agent", ["Begusarai"]);
  admin = await createTestUser("admin");
  users.push(editor.userId, owner.userId, agent.userId, admin.userId);
  await createPage(editor, { slug: LEGAL, type: "legal", titleEn: "Rules" });
  await createPage(editor, { slug: INFO, type: "info", titleEn: "About us" });
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await deleteTestUsers(users);
  await closeDb();
});

describe("token values", () => {
  it("come from Settings now, in both languages", async () => {
    const s = await getAllSettings();
    const values = await readTokenValues();
    expect(values.en.tokens.warranty_days).toBe(String(s.warranty_days));
    expect(values.hi.tokens.warranty_days).toBe(String(s.warranty_days));
    expect(values.en.labels.warranty_days).toBeTruthy();
    expect(typeof values.en.conditions["payment.online_enabled"]).toBe("boolean");
    expect(values.en.conditions["late_cancel_fee.next_booking"]).toBe(s.late_cancel_fee_next_booking);

    try {
      await saveSettings(admin, {
        warranty_days: { from: s.warranty_days, to: s.warranty_days + 7 },
        grievance_name: { from: s.grievance_name, to: "R. Kumar" },
        grievance_email: { from: s.grievance_email, to: "grievance@example.com" },
      });
      const after = await readTokenValues();
      expect(after.en.tokens.warranty_days).toBe(String(s.warranty_days + 7));
      expect(after.en.tokens["grievance.name"]).toBe("R. Kumar");
      expect(after.en.tokens["grievance.email"]).toBe("grievance@example.com");
      expect(renderTemplate("{{#if grievance.name}}Officer: {{grievance.name}}{{/if}}", after.en)).toBe("Officer: R. Kumar");
      await expectCode(saveSettings(admin, { grievance_email: { from: "grievance@example.com", to: "not an email" } }), "VALIDATION");
      await expectCode(saveSettings(admin, { grievance_phone: { from: s.grievance_phone, to: "12345" } }), "VALIDATION");
    } finally {
      const now = await getAllSettings();
      await saveSettings(admin, {
        warranty_days: { from: now.warranty_days, to: s.warranty_days },
        grievance_name: { from: now.grievance_name, to: s.grievance_name },
        grievance_email: { from: now.grievance_email, to: s.grievance_email },
      });
    }
  });
});

describe("the publish guard", () => {
  it("placeholders and broken tokens block a publish, a schedule and the cron", async () => {
    await save(INFO, "info", full("About us", "Call [OWNER: phone] or write.", "{{nope}} {{#if support_phone}}"));
    await expectCode(publishPage(editor, INFO), "CONTENT_INCOMPLETE", "placeholdersEn,tokensHi");
    await save(INFO, "info", { ...full("About us"), titleHi: "[OWNER: नाम]" });
    await expectCode(publishPage(editor, INFO), "CONTENT_INCOMPLETE", "placeholdersHi");
    const now = new Date();
    await expectCode(schedulePagePublish(editor, { slug: INFO, at: new Date(now.getTime() + HOUR).toISOString(), reconsent: false }, { now }), "CONTENT_INCOMPLETE", "placeholdersHi");

    // Fine when scheduled, broken by the time it's due: dropped, with the reason.
    await save(INFO, "info", full("About us", "Warranty: {{warranty_days}} days."));
    await schedulePagePublish(editor, { slug: INFO, at: new Date(now.getTime() + HOUR).toISOString(), reconsent: false }, { now });
    await save(INFO, "info", full("About us", "Warranty: {{warranty_days}} days. [OWNER: more]"));
    await publishDuePages({ now: new Date(now.getTime() + 2 * HOUR) });
    expect(await pageRow(INFO)).toMatchObject({ publishAt: null, status: "draft" });
    expect(await auditOf("cms.schedule_failed", editor.userId)).toEqual([{ slug: INFO, scheduled: true, problems: ["placeholdersEn"] }]);

    // Tokens with values publish; the stored text keeps the token, not today's value.
    await save(INFO, "info", full("About us", "Warranty: {{warranty_days}} days.", "{{#if payment.online_enabled}}ऑनलाइन{{/if}}"));
    expect(await publishPage(editor, INFO)).toMatchObject({ count: 1 });
    expect((await pageRow(INFO)).published).toMatchObject({ bodyEn: "Warranty: {{warranty_days}} days." });
  });

  it("Publish anyway: only a super_admin with CMS_ALLOW_PLACEHOLDERS=on, and only over placeholders", async () => {
    await save(LEGAL, "legal", full("Rules", "Grievance officer: [OWNER: name]"));
    vi.stubEnv("CMS_ALLOW_PLACEHOLDERS", "");
    await expectCode(publishPage(owner, LEGAL, undefined, { override: true }), "FORBIDDEN");
    vi.stubEnv("CMS_ALLOW_PLACEHOLDERS", "on");
    await expectCode(publishPage(editor, LEGAL, undefined, { override: true }), "FORBIDDEN");
    await expectCode(publishPage(owner, LEGAL), "CONTENT_INCOMPLETE", "placeholdersEn");

    // A broken token still has to be fixed first.
    await save(LEGAL, "legal", full("Rules", "Grievance officer: [OWNER: name]", "{{/if}}"));
    await expectCode(publishPage(owner, LEGAL, undefined, { override: true }), "CONTENT_INCOMPLETE", "tokensHi");

    await save(LEGAL, "legal", full("Rules", "Grievance officer: [OWNER: name]"));
    expect(await publishPage(owner, LEGAL, "staging copy", { override: true })).toMatchObject({ count: 1 });
    expect(await auditOf("cms.publish", owner.userId)).toEqual([{ slug: LEGAL, note: "staging copy", reconsent: false, override: true }]);

    // Clean text with the override: published, and the audit doesn't claim one.
    await save(LEGAL, "legal", full("Rules v2"));
    await publishPage(owner, LEGAL, undefined, { override: true });
    expect((await auditOf("cms.publish", owner.userId)).at(-1)).toEqual({ slug: LEGAL, note: null, reconsent: false });
    vi.unstubAllEnvs();
  });
});

describe("needs attention", () => {
  it("counts problems in the draft, or else in what is live", async () => {
    await save(INFO, "info", full("About us", "[OWNER: a] [OWNER: b] {{nope}}"));
    let attention = await pagesAttention(editor);
    expect(attention.counts[INFO]).toBe(3);
    expect(attention.counts[LEGAL]).toBe(0);
    expect(pagesNeedingAttention(attention)).toBeGreaterThanOrEqual(1);
    expect(attention.rows.find((r) => r.slug === INFO)).toMatchObject({ status: "draft" });

    // Published with a token that later has no value: the live page needs attention.
    await save(INFO, "info", full("About us", "Write to {{grievance.email}}."));
    await db.update(cmsPages).set({ published: { ...full("About us", "[OWNER: x]") }, status: "published" }).where(eq(cmsPages.slug, INFO));
    attention = await pagesAttention(editor);
    expect(attention.counts[INFO]).toBe(1);

    // Archived pages are skipped.
    await db.update(cmsPages).set({ status: "archived" }).where(eq(cmsPages.slug, INFO));
    expect((await pagesAttention(editor)).counts[INFO]).toBeUndefined();
    await expectCode(pagesAttention(agent), "FORBIDDEN");
  });
});

describe("legal review", () => {
  it("records who reviewed a legal version and when; refuses the rest", async () => {
    const page = await pageRow(LEGAL);
    const [latest] = await listPageVersions(editor, page.id);
    const now = new Date("2026-12-13T06:00:00Z");
    const input = { versionId: latest!.id, name: "Adv. Lal", on: "2026-12-10" };

    await expectCode(markLegalReviewed(agent, input, { now }), "FORBIDDEN");
    await expectCode(markLegalReviewed(editor, { ...input, on: "2026-12-14" }, { now }), "VALIDATION", "on");
    await expectCode(markLegalReviewed(editor, { ...input, name: " " }, { now }), "VALIDATION");
    await expectCode(markLegalReviewed(editor, { ...input, versionId: "00000000-0000-4000-8000-000000000000" }, { now }), "NOT_FOUND");
    const info = await pageRow(INFO);
    const [infoVersion] = await listPageVersions(editor, info.id);
    await expectCode(markLegalReviewed(editor, { ...input, versionId: infoVersion!.id }, { now }), "VALIDATION", "type");

    expect(await markLegalReviewed(editor, { ...input, on: "2026-12-13" }, { now })).toEqual({ slug: LEGAL });
    expect(await markLegalReviewed(editor, input, { now })).toEqual({ slug: LEGAL });
    expect((await listPageVersions(editor, page.id))[0]).toMatchObject({ reviewedByName: "Adv. Lal", reviewedOn: "2026-12-10" });
    const [row] = await db.select().from(cmsPageVersions).where(eq(cmsPageVersions.id, latest!.id));
    expect(row!.reviewedMarkedBy).toBe(editor.userId);
    expect((await auditOf("cms.legal_review", editor.userId)).at(-1)).toEqual({ slug: LEGAL, name: "Adv. Lal", on: "2026-12-10" });
  });
});

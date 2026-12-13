import { beforeEach, describe, expect, it, vi } from "vitest";
import { ROLE_PERMISSIONS } from "@/lib/auth/permissions";
import { AppError } from "@/lib/errors";
import type { StaffRole } from "@/lib/db/schema/enums";

// AC-T09 (09 §7.3): publishing expires only the published page's cache tag.

const cache = vi.hoisted(() => ({ updateTag: vi.fn(), refresh: vi.fn() }));
vi.mock("next/cache", () => cache);
const auth = vi.hoisted(() => ({ getSession: vi.fn() }));
vi.mock("@/lib/auth/session", () => auth);
const cms = vi.hoisted(() => ({
  saveBlockDraft: vi.fn(),
  publishBlocks: vi.fn(),
  restoreBlockVersion: vi.fn(),
  savePageDraft: vi.fn(),
  publishPage: vi.fn(),
  restorePageVersion: vi.fn(),
  createPage: vi.fn(),
  schedulePagePublish: vi.fn(),
  unschedulePagePublish: vi.fn(),
  markLegalReviewed: vi.fn(),
}));
vi.mock("@/lib/services/cms", () => cms);
const media = vi.hoisted(() => ({ uploadMedia: vi.fn(), updateMedia: vi.fn(), deleteMedia: vi.fn() }));
vi.mock("@/lib/services/media", () => media);
const site = vi.hoisted(() => ({ saveSiteSettings: vi.fn() }));
vi.mock("@/lib/services/site-settings", () => site);
const actions = await import("./admin-cms");

const as = (role: StaffRole) => auth.getSession.mockResolvedValue({ actor: { userId: "u1", role: "admin", staff: { role, cities: [], permissions: ROLE_PERMISSIONS[role] } } });

const info = vi.spyOn(console, "info").mockImplementation(() => {});

beforeEach(() => {
  vi.clearAllMocks();
  as("content_editor");
});

describe("publishing", () => {
  it("expires the one tag of the published page, then refreshes", async () => {
    cms.publishBlocks.mockResolvedValue({ count: 2, tag: "cms:home" });
    expect(await actions.publishBlocksAction("home", "New hero")).toEqual({ ok: true, value: 2 });
    expect(cms.publishBlocks).toHaveBeenCalledWith(expect.objectContaining({ userId: "u1" }), "home", "New hero");
    expect(cache.updateTag).toHaveBeenCalledTimes(1);
    expect(cache.updateTag).toHaveBeenCalledWith("cms:home");
    expect(cache.refresh).toHaveBeenCalled();
    expect(info).toHaveBeenCalledWith("[cms] published 2 → expired cache tag cms:home");

    cms.publishPage.mockResolvedValue({ count: 1, tag: "cms:page:privacy" });
    expect(await actions.publishPageAction("privacy")).toEqual({ ok: true, value: 1 });
    expect(cache.updateTag).toHaveBeenLastCalledWith("cms:page:privacy");
  });

  it("a page with re-consent also expires the consent versions (AC-T11)", async () => {
    cms.publishPage.mockResolvedValue({ count: 1, tag: "cms:page:privacy", also: ["cms:consent"] });
    expect(await actions.publishPageAction("privacy", "v2", true)).toEqual({ ok: true, value: 1 });
    expect(cms.publishPage).toHaveBeenCalledWith(expect.objectContaining({ userId: "u1" }), "privacy", "v2", { reconsent: true });
    expect(cache.updateTag.mock.calls).toEqual([["cms:page:privacy"], ["cms:consent"]]);
    expect(info).toHaveBeenCalledWith("[cms] published 1 → expired cache tag cms:page:privacy, cms:consent");
  });

  it("Publish anyway passes the override on; a legal review refreshes (AC-T24)", async () => {
    cms.publishPage.mockResolvedValue({ count: 1, tag: "cms:page:terms" });
    await actions.publishPageAction("terms", "", false, true);
    expect(cms.publishPage).toHaveBeenCalledWith(expect.anything(), "terms", "", { reconsent: false, override: true });
    cms.markLegalReviewed.mockResolvedValue(undefined);
    const input = { versionId: "v1", name: "Adv. Lal", on: "2026-12-10" };
    expect(await actions.markLegalReviewedAction(input)).toEqual({ ok: true, value: undefined });
    expect(cms.markLegalReviewed).toHaveBeenCalledWith(expect.objectContaining({ userId: "u1" }), input);
    expect(cache.refresh).toHaveBeenCalledTimes(2);
  });

  it("nothing to publish: no tag expires", async () => {
    cms.publishBlocks.mockResolvedValue({ count: 0, tag: "cms:home" });
    cms.publishPage.mockResolvedValue({ count: 0, tag: "cms:page:privacy" });
    await actions.publishBlocksAction("home");
    await actions.publishPageAction("privacy");
    expect(cache.updateTag).not.toHaveBeenCalled();
    expect(info).not.toHaveBeenCalled();
  });

  it("needs cms.publish: an ops agent is refused before the service runs", async () => {
    as("ops_agent");
    expect(await actions.publishBlocksAction("home")).toEqual({ ok: false, code: "FORBIDDEN" });
    expect(cms.publishBlocks).not.toHaveBeenCalled();
  });
});

describe("pages (AC-T11)", () => {
  it("New page: no refresh (the form opens the editor); Schedule answers the time; Cancel schedule refreshes", async () => {
    cms.createPage.mockResolvedValue({ slug: "careers" });
    expect(await actions.createPageAction({ slug: "careers" })).toEqual({ ok: true, value: { slug: "careers" } });
    expect(cache.refresh).not.toHaveBeenCalled();
    as("ops_manager");
    expect(await actions.createPageAction({ slug: "careers" })).toEqual({ ok: false, code: "FORBIDDEN" });
    as("content_editor");
    cms.schedulePagePublish.mockResolvedValue({ slug: "privacy", at: new Date("2026-12-20T03:30:00Z") });
    expect(await actions.schedulePageAction({ slug: "privacy" })).toEqual({ ok: true, value: "2026-12-20T03:30:00.000Z" });
    cms.unschedulePagePublish.mockResolvedValue({ slug: "privacy" });
    expect(await actions.unschedulePageAction("privacy")).toEqual({ ok: true, value: { slug: "privacy" } });
    expect(cache.refresh).toHaveBeenCalledTimes(2);
    expect(cache.updateTag).not.toHaveBeenCalled();
  });

  it("an incomplete page names its fields", async () => {
    cms.schedulePagePublish.mockRejectedValue(new AppError("CONTENT_INCOMPLETE", "titleHi,bodyHi"));
    expect(await actions.schedulePageAction({ slug: "privacy" })).toEqual({ ok: false, code: "CONTENT_INCOMPLETE", detail: "titleHi,bodyHi" });
  });
});

describe("site settings and images (AC-T10)", () => {
  it("saving changed site settings expires cms:settings; nothing changed expires nothing", async () => {
    site.saveSiteSettings.mockResolvedValueOnce({ changed: ["contact", "seo"] });
    expect(await actions.saveSiteSettingsAction({ values: {}, loaded: {} })).toEqual({ ok: true, value: 2 });
    expect(cache.updateTag).toHaveBeenCalledWith("cms:settings");
    cache.updateTag.mockClear();
    site.saveSiteSettings.mockResolvedValueOnce({ changed: [] });
    expect(await actions.saveSiteSettingsAction({})).toEqual({ ok: true, value: 0 });
    expect(cache.updateTag).not.toHaveBeenCalled();
  });

  it("editing or deleting an image expires cms:media (pages showing it)", async () => {
    await actions.updateMediaAction("m1", {});
    await actions.deleteMediaAction("m1");
    expect(cache.updateTag.mock.calls).toEqual([["cms:media"], ["cms:media"]]);
  });

  it("an incomplete home page names its fields", async () => {
    cms.publishBlocks.mockRejectedValueOnce(new AppError("CONTENT_INCOMPLETE", "hero.title,hero.image"));
    expect(await actions.publishBlocksAction("home")).toEqual({ ok: false, code: "CONTENT_INCOMPLETE", detail: "hero.title,hero.image" });
  });
});

describe("other CMS actions", () => {
  it("drafts don't refresh; restores and media changes do", async () => {
    cms.saveBlockDraft.mockResolvedValue({ id: "b1", updatedAt: "2026-12-10T05:00:00.000Z" });
    expect(await actions.saveBlockDraftAction({})).toEqual({ ok: true, value: { id: "b1", updatedAt: "2026-12-10T05:00:00.000Z" } });
    cms.savePageDraft.mockResolvedValue({ id: "p1", updatedAt: "x" });
    await actions.savePageDraftAction({});
    expect(cache.refresh).not.toHaveBeenCalled();
    await actions.restoreBlockVersionAction("v1");
    await actions.restorePageVersionAction("v2");
    await actions.updateMediaAction("m1", {});
    await actions.deleteMediaAction("m1");
    expect(cms.restoreBlockVersion).toHaveBeenCalledWith(expect.anything(), "v1");
    expect(cms.restorePageVersion).toHaveBeenCalledWith(expect.anything(), "v2");
    expect(media.updateMedia).toHaveBeenCalledWith(expect.anything(), "m1", {});
    expect(media.deleteMedia).toHaveBeenCalledWith(expect.anything(), "m1");
    expect(cache.refresh).toHaveBeenCalledTimes(4);
  });

  it("an upload passes the bytes and the name; a form without a file is refused", async () => {
    media.uploadMedia.mockResolvedValue({ id: "m1", width: 10, height: 20 });
    const form = new FormData();
    form.set("file", new Blob([new Uint8Array([1, 2, 3])]));
    form.set("name", "Hero.webp");
    expect(await actions.uploadMediaAction(form)).toEqual({ ok: true, value: { id: "m1", width: 10, height: 20 } });
    expect(media.uploadMedia).toHaveBeenCalledWith(expect.anything(), new Uint8Array([1, 2, 3]), "Hero.webp");
    expect(await actions.uploadMediaAction(new FormData())).toEqual({ ok: false, code: "VALIDATION" });
  });

  it("service errors become codes; MEDIA_IN_USE says where; anything else is logged", async () => {
    media.deleteMedia.mockRejectedValueOnce(new AppError("MEDIA_IN_USE", "home · hero"));
    expect(await actions.deleteMediaAction("m1")).toEqual({ ok: false, code: "MEDIA_IN_USE", detail: "home · hero" });
    cms.saveBlockDraft.mockRejectedValueOnce(new AppError("CONTENT_CHANGED"));
    expect(await actions.saveBlockDraftAction({})).toEqual({ ok: false, code: "CONTENT_CHANGED" });
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    cms.publishPage.mockRejectedValueOnce(new Error("db down"));
    expect(await actions.publishPageAction("privacy")).toEqual({ ok: false, code: "VALIDATION" });
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });
});

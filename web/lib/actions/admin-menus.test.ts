import { beforeEach, describe, expect, it, vi } from "vitest";
import { ROLE_PERMISSIONS } from "@/lib/auth/permissions";
import { AppError } from "@/lib/errors";

// AC-T19 (09 §7.10): menu actions expire `cms:menus` only when a publish changed the site.

const cache = vi.hoisted(() => ({ updateTag: vi.fn(), refresh: vi.fn() }));
vi.mock("next/cache", () => cache);
const auth = vi.hoisted(() => ({ getSession: vi.fn() }));
vi.mock("@/lib/auth/session", () => auth);
const service = vi.hoisted(() => ({ saveMenuDraft: vi.fn(), publishMenu: vi.fn(), discardMenuDraft: vi.fn() }));
vi.mock("@/lib/services/menus", () => service);
const actions = await import("./admin-menus");

const info = vi.spyOn(console, "info").mockImplementation(() => {});
const error = vi.spyOn(console, "error").mockImplementation(() => {});

beforeEach(() => {
  vi.clearAllMocks();
  auth.getSession.mockResolvedValue({ actor: { userId: "u1", role: "admin", staff: { role: "content_editor", cities: [], permissions: ROLE_PERMISSIONS.content_editor } } });
});

describe("menu actions", () => {
  it("a publish expires the tag; a draft only refreshes", async () => {
    service.publishMenu.mockResolvedValue({ updatedAt: "2026-12-14T06:00:00.000Z", tag: "cms:menus" });
    expect(await actions.publishMenuAction({ x: 1 })).toEqual({ ok: true, value: { updatedAt: "2026-12-14T06:00:00.000Z" } });
    expect(service.publishMenu).toHaveBeenCalledWith(expect.objectContaining({ userId: "u1" }), { x: 1 });
    expect(cache.updateTag).toHaveBeenCalledWith("cms:menus");
    expect(info).toHaveBeenCalledWith("[cms] menu published → expired cache tag cms:menus");

    service.saveMenuDraft.mockResolvedValue({ updatedAt: "2026-12-14T06:01:00.000Z", tag: null });
    expect(await actions.saveMenuDraftAction({ y: 1 })).toEqual({ ok: true, value: { updatedAt: "2026-12-14T06:01:00.000Z" } });
    service.discardMenuDraft.mockResolvedValue({ updatedAt: null, tag: null });
    expect(await actions.discardMenuDraftAction({ key: "header" })).toEqual({ ok: true, value: { updatedAt: null } });
    expect(cache.updateTag).toHaveBeenCalledTimes(1);
    expect(cache.refresh).toHaveBeenCalledTimes(3);
  });

  it("refusals come back as codes (incomplete with the problems); a crash is logged", async () => {
    service.publishMenu.mockRejectedValueOnce(new AppError("CONTENT_INCOMPLETE", "titleHi,a1:page"));
    expect(await actions.publishMenuAction({})).toEqual({ ok: false, code: "CONTENT_INCOMPLETE", detail: "titleHi,a1:page" });
    service.saveMenuDraft.mockRejectedValueOnce(new AppError("CONTENT_CHANGED"));
    expect(await actions.saveMenuDraftAction({})).toEqual({ ok: false, code: "CONTENT_CHANGED" });
    service.discardMenuDraft.mockRejectedValueOnce(new Error("db down"));
    expect(await actions.discardMenuDraftAction({})).toEqual({ ok: false, code: "VALIDATION" });
    expect(error).toHaveBeenCalledWith("[admin] menu action failed", expect.any(Error));
  });

  it("needs cms.edit", async () => {
    auth.getSession.mockResolvedValue({ actor: { userId: "u2", role: "admin", staff: { role: "finance", cities: [], permissions: ROLE_PERMISSIONS.finance } } });
    expect(await actions.saveMenuDraftAction({})).toMatchObject({ ok: false, code: "FORBIDDEN" });
    expect(service.saveMenuDraft).not.toHaveBeenCalled();
  });
});

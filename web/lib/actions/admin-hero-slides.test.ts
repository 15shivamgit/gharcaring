import { beforeEach, describe, expect, it, vi } from "vitest";
import { ROLE_PERMISSIONS } from "@/lib/auth/permissions";
import { AppError } from "@/lib/errors";

// AC-T18 (09 §7.3): slide actions expire `cms:hero-slides` only when the live site changed.

const cache = vi.hoisted(() => ({ updateTag: vi.fn(), refresh: vi.fn() }));
vi.mock("next/cache", () => cache);
const auth = vi.hoisted(() => ({ getSession: vi.fn() }));
vi.mock("@/lib/auth/session", () => auth);
const service = vi.hoisted(() => ({ saveHeroSlide: vi.fn(), deleteHeroSlide: vi.fn(), reorderHeroSlides: vi.fn() }));
vi.mock("@/lib/services/hero-slides", () => service);
const actions = await import("./admin-hero-slides");

const info = vi.spyOn(console, "info").mockImplementation(() => {});
const error = vi.spyOn(console, "error").mockImplementation(() => {});

beforeEach(() => {
  vi.clearAllMocks();
  auth.getSession.mockResolvedValue({ actor: { userId: "u1", role: "admin", staff: { role: "content_editor", cities: [], permissions: ROLE_PERMISSIONS.content_editor } } });
});

describe("hero slide actions", () => {
  it("a live change expires the tag; a draft only refreshes", async () => {
    service.saveHeroSlide.mockResolvedValue({ id: "s1", updatedAt: "2026-12-13T06:00:00.000Z", tag: "cms:hero-slides" });
    expect(await actions.saveHeroSlideAction({ x: 1 })).toEqual({ ok: true, value: { id: "s1", updatedAt: "2026-12-13T06:00:00.000Z" } });
    expect(service.saveHeroSlide).toHaveBeenCalledWith(expect.objectContaining({ userId: "u1" }), { x: 1 });
    expect(cache.updateTag).toHaveBeenCalledWith("cms:hero-slides");
    expect(info).toHaveBeenCalledWith("[cms] hero slide changed → expired cache tag cms:hero-slides");

    service.deleteHeroSlide.mockResolvedValue({ tag: null });
    expect(await actions.deleteHeroSlideAction("s1")).toEqual({ ok: true, value: {} });
    expect(service.deleteHeroSlide).toHaveBeenCalledWith(expect.anything(), "s1");

    service.reorderHeroSlides.mockResolvedValue({ tag: null });
    expect(await actions.reorderHeroSlidesAction(["s2", "s1"])).toEqual({ ok: true, value: {} });
    expect(service.reorderHeroSlides).toHaveBeenCalledWith(expect.anything(), ["s2", "s1"]);
    expect(cache.updateTag).toHaveBeenCalledTimes(1);
    expect(cache.refresh).toHaveBeenCalledTimes(3);
  });

  it("refusals come back as codes (incomplete with the fields); a crash is logged", async () => {
    service.saveHeroSlide.mockRejectedValueOnce(new AppError("CONTENT_INCOMPLETE", "titleHi,desktopImage"));
    expect(await actions.saveHeroSlideAction({})).toEqual({ ok: false, code: "CONTENT_INCOMPLETE", detail: "titleHi,desktopImage" });
    service.reorderHeroSlides.mockRejectedValueOnce(new AppError("CONTENT_CHANGED"));
    expect(await actions.reorderHeroSlidesAction([])).toEqual({ ok: false, code: "CONTENT_CHANGED" });
    service.deleteHeroSlide.mockRejectedValueOnce(new Error("db down"));
    expect(await actions.deleteHeroSlideAction("s1")).toEqual({ ok: false, code: "VALIDATION" });
    expect(error).toHaveBeenCalledWith("[admin] hero slide action failed", expect.any(Error));
  });

  it("needs cms.edit", async () => {
    auth.getSession.mockResolvedValue({ actor: { userId: "u2", role: "admin", staff: { role: "finance", cities: [], permissions: ROLE_PERMISSIONS.finance } } });
    expect(await actions.reorderHeroSlidesAction([])).toMatchObject({ ok: false, code: "FORBIDDEN" });
    expect(service.reorderHeroSlides).not.toHaveBeenCalled();
  });
});

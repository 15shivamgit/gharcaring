import { beforeEach, describe, expect, it, vi } from "vitest";
import { ROLE_PERMISSIONS } from "@/lib/auth/permissions";
import { AppError } from "@/lib/errors";

// AC-T13 (09 §7.3): banner actions expire `cms:banners` only when the live site changed.

const cache = vi.hoisted(() => ({ updateTag: vi.fn(), refresh: vi.fn() }));
vi.mock("next/cache", () => cache);
const auth = vi.hoisted(() => ({ getSession: vi.fn() }));
vi.mock("@/lib/auth/session", () => auth);
const service = vi.hoisted(() => ({ saveBanner: vi.fn(), deleteBanner: vi.fn() }));
vi.mock("@/lib/services/banners", () => service);
const actions = await import("./admin-banners");

const info = vi.spyOn(console, "info").mockImplementation(() => {});
const error = vi.spyOn(console, "error").mockImplementation(() => {});

beforeEach(() => {
  vi.clearAllMocks();
  auth.getSession.mockResolvedValue({ actor: { userId: "u1", role: "admin", staff: { role: "content_editor", cities: [], permissions: ROLE_PERMISSIONS.content_editor } } });
});

describe("banner actions", () => {
  it("a live change expires the tag; a draft only refreshes", async () => {
    service.saveBanner.mockResolvedValue({ id: "b1", updatedAt: "2026-12-13T06:00:00.000Z", tag: "cms:banners" });
    expect(await actions.saveBannerAction({ x: 1 })).toEqual({ ok: true, value: { id: "b1", updatedAt: "2026-12-13T06:00:00.000Z" } });
    expect(service.saveBanner).toHaveBeenCalledWith(expect.objectContaining({ userId: "u1" }), { x: 1 });
    expect(cache.updateTag).toHaveBeenCalledWith("cms:banners");
    expect(info).toHaveBeenCalledWith("[cms] banner changed → expired cache tag cms:banners");

    service.deleteBanner.mockResolvedValue({ tag: null });
    expect(await actions.deleteBannerAction("b1")).toEqual({ ok: true, value: {} });
    expect(service.deleteBanner).toHaveBeenCalledWith(expect.anything(), "b1");
    expect(cache.updateTag).toHaveBeenCalledTimes(1);
    expect(cache.refresh).toHaveBeenCalledTimes(2);
  });

  it("refusals come back as codes (incomplete with the fields); a crash is logged", async () => {
    service.saveBanner.mockRejectedValueOnce(new AppError("CONTENT_INCOMPLETE", "messageHi,window"));
    expect(await actions.saveBannerAction({})).toEqual({ ok: false, code: "CONTENT_INCOMPLETE", detail: "messageHi,window" });
    service.saveBanner.mockRejectedValueOnce(new AppError("CONTENT_CHANGED"));
    expect(await actions.saveBannerAction({})).toEqual({ ok: false, code: "CONTENT_CHANGED" });
    service.deleteBanner.mockRejectedValueOnce(new Error("db down"));
    expect(await actions.deleteBannerAction("b1")).toEqual({ ok: false, code: "VALIDATION" });
    expect(error).toHaveBeenCalledWith("[admin] banner action failed", expect.any(Error));
  });

  it("needs cms.edit", async () => {
    auth.getSession.mockResolvedValue({ actor: { userId: "u2", role: "admin", staff: { role: "finance", cities: [], permissions: ROLE_PERMISSIONS.finance } } });
    expect(await actions.saveBannerAction({})).toMatchObject({ ok: false, code: "FORBIDDEN" });
    expect(service.saveBanner).not.toHaveBeenCalled();
  });
});

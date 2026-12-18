import { beforeEach, describe, expect, it, vi } from "vitest";
import { ROLE_PERMISSIONS } from "@/lib/auth/permissions";
import { AppError } from "@/lib/errors";

// P8-T07 + AC-T14 (09 §7.3): saving a city page expires `cms:city-pages` only when the live site changed.

const cache = vi.hoisted(() => ({ updateTag: vi.fn(), refresh: vi.fn() }));
vi.mock("next/cache", () => cache);
const auth = vi.hoisted(() => ({ getSession: vi.fn() }));
vi.mock("@/lib/auth/session", () => auth);
const service = vi.hoisted(() => ({ saveCityPage: vi.fn() }));
vi.mock("@/lib/services/cms-city-pages", () => service);
const { saveCityPageAction } = await import("./admin-city-pages");

const info = vi.spyOn(console, "info").mockImplementation(() => {});
const error = vi.spyOn(console, "error").mockImplementation(() => {});

beforeEach(() => {
  vi.clearAllMocks();
  auth.getSession.mockResolvedValue({ actor: { userId: "u1", role: "admin", staff: { role: "content_editor", cities: [], permissions: ROLE_PERMISSIONS.content_editor } } });
});

describe("saveCityPageAction", () => {
  it("a live change expires the tag; a draft only refreshes", async () => {
    service.saveCityPage.mockResolvedValueOnce({ updatedAt: "2026-12-18T06:00:00.000Z", tag: "cms:city-pages" });
    expect(await saveCityPageAction({ x: 1 })).toEqual({ ok: true, value: { updatedAt: "2026-12-18T06:00:00.000Z" } });
    expect(service.saveCityPage).toHaveBeenCalledWith(expect.objectContaining({ userId: "u1" }), { x: 1 });
    expect(cache.updateTag).toHaveBeenCalledWith("cms:city-pages");
    expect(info).toHaveBeenCalledWith("[cms] city page changed → expired cache tag cms:city-pages");

    service.saveCityPage.mockResolvedValueOnce({ updatedAt: "x", tag: null });
    await saveCityPageAction({});
    expect(cache.updateTag).toHaveBeenCalledTimes(1);
    expect(cache.refresh).toHaveBeenCalledTimes(2);
  });

  it("answers the error code, with the fields for an incomplete page", async () => {
    service.saveCityPage.mockRejectedValueOnce(new AppError("CONTENT_INCOMPLETE", "introEn,introHi:duplicate"));
    expect(await saveCityPageAction({})).toEqual({ ok: false, code: "CONTENT_INCOMPLETE", detail: "introEn,introHi:duplicate" });
    service.saveCityPage.mockRejectedValueOnce(new AppError("CONTENT_CHANGED"));
    expect(await saveCityPageAction({})).toEqual({ ok: false, code: "CONTENT_CHANGED" });
    service.saveCityPage.mockRejectedValueOnce(new Error("db down"));
    expect(await saveCityPageAction({})).toEqual({ ok: false, code: "VALIDATION" });
    expect(error).toHaveBeenCalled();
    expect(cache.refresh).not.toHaveBeenCalled();
  });

  it("needs cms.edit", async () => {
    auth.getSession.mockResolvedValue({ actor: { userId: "u2", role: "admin", staff: { role: "finance", cities: [], permissions: ROLE_PERMISSIONS.finance } } });
    expect(await saveCityPageAction({})).toEqual({ ok: false, code: "FORBIDDEN" });
    expect(service.saveCityPage).not.toHaveBeenCalled();
  });
});

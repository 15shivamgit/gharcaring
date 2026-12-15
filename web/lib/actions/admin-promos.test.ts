import { beforeEach, describe, expect, it, vi } from "vitest";
import { ROLE_PERMISSIONS } from "@/lib/auth/permissions";
import { AppError } from "@/lib/errors";

// AC-T22 (09 §7.12–7.13): announcement bar and popup actions expire their tag only when the live site changed.

const cache = vi.hoisted(() => ({ updateTag: vi.fn(), refresh: vi.fn() }));
vi.mock("next/cache", () => cache);
const auth = vi.hoisted(() => ({ getSession: vi.fn() }));
vi.mock("@/lib/auth/session", () => auth);
const announcement = vi.hoisted(() => ({ saveAnnouncement: vi.fn() }));
vi.mock("@/lib/services/announcement", () => announcement);
const popups = vi.hoisted(() => ({ savePopup: vi.fn(), deletePopup: vi.fn() }));
vi.mock("@/lib/services/popups", () => popups);
const actions = await import("./admin-promos");

const info = vi.spyOn(console, "info").mockImplementation(() => {});
const error = vi.spyOn(console, "error").mockImplementation(() => {});
const staff = (role: keyof typeof ROLE_PERMISSIONS) => ({ actor: { userId: "u1", role: "admin", staff: { role, cities: [], permissions: ROLE_PERMISSIONS[role] } } });

beforeEach(() => {
  vi.clearAllMocks();
  auth.getSession.mockResolvedValue(staff("content_editor"));
});

describe("announcement bar", () => {
  it("a change expires cms:announcement; an unchanged save only refreshes", async () => {
    announcement.saveAnnouncement.mockResolvedValueOnce({ updatedAt: "2026-12-15T06:00:00.000Z", changed: true });
    expect(await actions.saveAnnouncementAction({ value: 1 })).toEqual({ ok: true, value: { updatedAt: "2026-12-15T06:00:00.000Z", changed: true } });
    expect(announcement.saveAnnouncement).toHaveBeenCalledWith(expect.objectContaining({ userId: "u1" }), { value: 1 });
    expect(cache.updateTag).toHaveBeenCalledWith("cms:announcement");
    expect(info).toHaveBeenCalledWith("[cms] announcement changed → expired cache tag cms:announcement");
    announcement.saveAnnouncement.mockResolvedValueOnce({ updatedAt: "2026-12-15T06:00:00.000Z", changed: false });
    await actions.saveAnnouncementAction({});
    expect(cache.updateTag).toHaveBeenCalledTimes(1);
    expect(cache.refresh).toHaveBeenCalledTimes(2);
  });

  it("refusals come back as codes, with what is missing", async () => {
    announcement.saveAnnouncement.mockRejectedValueOnce(new AppError("CONTENT_INCOMPLETE", "lines.0.hi"));
    expect(await actions.saveAnnouncementAction({})).toEqual({ ok: false, code: "CONTENT_INCOMPLETE", detail: "lines.0.hi" });
    announcement.saveAnnouncement.mockRejectedValueOnce(new AppError("CONTENT_CHANGED"));
    expect(await actions.saveAnnouncementAction({})).toEqual({ ok: false, code: "CONTENT_CHANGED" });
  });

  it("needs cms.publish", async () => {
    auth.getSession.mockResolvedValue(staff("finance"));
    expect(await actions.saveAnnouncementAction({})).toMatchObject({ ok: false, code: "FORBIDDEN" });
    expect(announcement.saveAnnouncement).not.toHaveBeenCalled();
  });
});

describe("popups", () => {
  it("a live change expires cms:popups; a draft only refreshes; a crash is logged", async () => {
    popups.savePopup.mockResolvedValue({ id: "p1", updatedAt: "2026-12-15T06:00:00.000Z", tag: "cms:popups" });
    expect(await actions.savePopupAction({ x: 1 })).toEqual({ ok: true, value: { id: "p1", updatedAt: "2026-12-15T06:00:00.000Z" } });
    expect(cache.updateTag).toHaveBeenCalledWith("cms:popups");
    popups.deletePopup.mockResolvedValue({ tag: null });
    expect(await actions.deletePopupAction("p1")).toEqual({ ok: true, value: {} });
    expect(popups.deletePopup).toHaveBeenCalledWith(expect.anything(), "p1");
    expect(cache.updateTag).toHaveBeenCalledTimes(1);
    popups.deletePopup.mockRejectedValueOnce(new Error("db down"));
    expect(await actions.deletePopupAction("p1")).toEqual({ ok: false, code: "VALIDATION" });
    expect(error).toHaveBeenCalledWith("[admin] popup action failed", expect.any(Error));
  });
});

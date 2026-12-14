import { beforeEach, describe, expect, it, vi } from "vitest";
import { ROLE_PERMISSIONS } from "@/lib/auth/permissions";
import { AppError } from "@/lib/errors";

// AC-T20 (09 §7.9): saving the theme expires `cms:theme` only when it changed; the icon PNG rides along.

const cache = vi.hoisted(() => ({ updateTag: vi.fn(), refresh: vi.fn() }));
vi.mock("next/cache", () => cache);
const auth = vi.hoisted(() => ({ getSession: vi.fn() }));
vi.mock("@/lib/auth/session", () => auth);
const service = vi.hoisted(() => ({ saveTheme: vi.fn() }));
vi.mock("@/lib/services/theme", () => service);
const { saveThemeAction } = await import("./admin-theme");

const info = vi.spyOn(console, "info").mockImplementation(() => {});
const error = vi.spyOn(console, "error").mockImplementation(() => {});

const form = (input: unknown, icon?: Blob) => {
  const data = new FormData();
  if (input !== undefined) data.set("input", typeof input === "string" ? input : JSON.stringify(input));
  if (icon) data.set("icon", icon, "app-icon.png");
  return data;
};

beforeEach(() => {
  vi.clearAllMocks();
  auth.getSession.mockResolvedValue({ actor: { userId: "u1", role: "admin", staff: { role: "content_editor", cities: [], permissions: ROLE_PERMISSIONS.content_editor } } });
});

describe("saveThemeAction", () => {
  it("passes the input and the icon bytes; a change expires cms:theme", async () => {
    service.saveTheme.mockResolvedValue({ updatedAt: "2026-12-14T10:00:00.000Z", changed: true });
    const result = await saveThemeAction(form({ preset: "teal" }, new Blob([new Uint8Array([1, 2, 3])], { type: "image/png" })));
    expect(result).toEqual({ ok: true, value: { updatedAt: "2026-12-14T10:00:00.000Z", changed: true } });
    expect(service.saveTheme).toHaveBeenCalledWith(expect.objectContaining({ userId: "u1" }), { preset: "teal" }, new Uint8Array([1, 2, 3]));
    expect(cache.updateTag).toHaveBeenCalledWith("cms:theme");
    expect(info).toHaveBeenCalledWith("[cms] theme saved → expired cache tag cms:theme");
    expect(cache.refresh).toHaveBeenCalled();
  });

  it("nothing changed: no tag; no input: the service decides", async () => {
    service.saveTheme.mockResolvedValue({ updatedAt: "2026-12-14T10:00:00.000Z", changed: false });
    await saveThemeAction(form({ preset: "navy" }));
    expect(service.saveTheme).toHaveBeenCalledWith(expect.anything(), { preset: "navy" }, null);
    await saveThemeAction(form(undefined));
    expect(service.saveTheme).toHaveBeenLastCalledWith(expect.anything(), null, null);
    expect(cache.updateTag).not.toHaveBeenCalled();
  });

  it("refusals come back as codes; broken JSON or a crash is a logged VALIDATION", async () => {
    service.saveTheme.mockRejectedValueOnce(new AppError("CONTENT_CHANGED"));
    expect(await saveThemeAction(form({}))).toEqual({ ok: false, code: "CONTENT_CHANGED" });
    expect(await saveThemeAction(form("{nope"))).toEqual({ ok: false, code: "VALIDATION" });
    service.saveTheme.mockRejectedValueOnce(new Error("disk full"));
    expect(await saveThemeAction(form({}))).toEqual({ ok: false, code: "VALIDATION" });
    expect(error).toHaveBeenCalledTimes(2);
  });

  it("needs cms.publish", async () => {
    auth.getSession.mockResolvedValue({ actor: { userId: "u2", role: "admin", staff: { role: "ops_agent", cities: [], permissions: ROLE_PERMISSIONS.ops_agent } } });
    expect(await saveThemeAction(form({}))).toMatchObject({ ok: false, code: "FORBIDDEN" });
    expect(service.saveTheme).not.toHaveBeenCalled();
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";
import { ROLE_PERMISSIONS } from "@/lib/auth/permissions";
import { AppError } from "@/lib/errors";

// AC-T21 (09 §7.11): redirect actions pass the actor on, refresh, and answer error codes.

const cache = vi.hoisted(() => ({ updateTag: vi.fn(), refresh: vi.fn() }));
vi.mock("next/cache", () => cache);
const auth = vi.hoisted(() => ({ getSession: vi.fn() }));
vi.mock("@/lib/auth/session", () => auth);
const service = vi.hoisted(() => ({ saveRedirect: vi.fn(), deleteRedirect: vi.fn(), importRedirects: vi.fn() }));
vi.mock("@/lib/services/redirects", () => service);
const actions = await import("./admin-redirects");

const error = vi.spyOn(console, "error").mockImplementation(() => {});
const actor = expect.objectContaining({ userId: "u1" });

beforeEach(() => {
  vi.clearAllMocks();
  auth.getSession.mockResolvedValue({ actor: { userId: "u1", role: "admin", staff: { role: "content_editor", cities: [], permissions: ROLE_PERMISSIONS.content_editor } } });
});

describe("redirect actions", () => {
  it("save, delete and import", async () => {
    service.saveRedirect.mockResolvedValue("r1");
    expect(await actions.saveRedirectAction("", { from: "/a" })).toEqual({ ok: true });
    expect(service.saveRedirect).toHaveBeenLastCalledWith(actor, null, { from: "/a" });
    await actions.saveRedirectAction("r1", { from: "/a" });
    expect(service.saveRedirect).toHaveBeenLastCalledWith(actor, "r1", { from: "/a" });
    await actions.saveRedirectAction(7, {});
    expect(service.saveRedirect).toHaveBeenLastCalledWith(actor, null, {});

    expect(await actions.deleteRedirectAction("r1")).toEqual({ ok: true });
    await actions.deleteRedirectAction(null);
    expect(service.deleteRedirect).toHaveBeenLastCalledWith(actor, "");

    service.importRedirects.mockResolvedValue({ added: 1, updated: 0, problems: [] });
    expect(await actions.importRedirectsAction("/a,/b")).toEqual({ ok: true, added: 1, updated: 0, problems: [] });
    expect(cache.refresh).toHaveBeenCalledTimes(6);
  });

  it("refusals come back as codes; a crash is logged", async () => {
    service.saveRedirect.mockRejectedValueOnce(new AppError("REDIRECT_LOOP"));
    expect(await actions.saveRedirectAction("", {})).toEqual({ ok: false, code: "REDIRECT_LOOP" });
    service.importRedirects.mockRejectedValueOnce(new Error("db down"));
    expect(await actions.importRedirectsAction("x")).toEqual({ ok: false, code: "generic" });
    expect(error).toHaveBeenCalledWith("[admin-redirects]", "db down");
    service.deleteRedirect.mockRejectedValueOnce("odd");
    expect(await actions.deleteRedirectAction("r1")).toEqual({ ok: false, code: "generic" });
    expect(error).toHaveBeenCalledWith("[admin-redirects]", "odd");
    expect(cache.refresh).not.toHaveBeenCalled();
  });

  it("needs cms.edit", async () => {
    auth.getSession.mockResolvedValue({ actor: { userId: "u2", role: "admin", staff: { role: "finance", cities: [], permissions: ROLE_PERMISSIONS.finance } } });
    expect(await actions.saveRedirectAction("", {})).toEqual({ ok: false, code: "FORBIDDEN" });
    expect(service.saveRedirect).not.toHaveBeenCalled();
  });
});

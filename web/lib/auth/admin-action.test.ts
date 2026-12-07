import { beforeEach, describe, expect, it, vi } from "vitest";
import { ROLE_PERMISSIONS } from "./permissions";

// AC-T01: every admin server action goes through adminAction(permission, handler).

const auth = vi.hoisted(() => ({ getSession: vi.fn() }));
vi.mock("./session", () => auth);
const { adminAction } = await import("./admin-action");

const session = (role: "ops_agent" | "content_editor") => ({
  actor: { userId: "u1", role: "admin", staff: { role, cities: [], permissions: ROLE_PERMISSIONS[role] } },
});

describe("adminAction", () => {
  const handler = vi.fn(async (_actor: unknown, a: string, b: number) => ({ ok: true as const, echo: `${a}${b}` }));
  const action = adminAction("booking.assign", handler);

  beforeEach(() => {
    handler.mockClear();
    auth.getSession.mockReset();
  });

  it("signed out → UNAUTHENTICATED, without running the handler", async () => {
    auth.getSession.mockResolvedValue(null);
    expect(await action("x", 1)).toEqual({ ok: false, code: "UNAUTHENTICATED" });
    expect(handler).not.toHaveBeenCalled();
  });

  it("without the permission → FORBIDDEN", async () => {
    auth.getSession.mockResolvedValue(session("content_editor"));
    expect(await action("x", 1)).toEqual({ ok: false, code: "FORBIDDEN" });
    expect(handler).not.toHaveBeenCalled();
  });

  it("with it: the handler gets the session's actor and the arguments", async () => {
    const s = session("ops_agent");
    auth.getSession.mockResolvedValue(s);
    expect(await action("x", 1)).toEqual({ ok: true, echo: "x1" });
    expect(handler).toHaveBeenCalledWith(s.actor, "x", 1);
  });
});

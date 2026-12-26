import { beforeEach, describe, expect, it, vi } from "vitest";
import { ROLE_PERMISSIONS } from "@/lib/auth/permissions";
import type { StaffRole } from "@/lib/db/schema/enums";
import { AppError } from "@/lib/errors";

// P9-T13 (06 §19.5): the Chat card's actions — who may call which, what reaches the service, codes back.

const auth = vi.hoisted(() => ({ getSession: vi.fn() }));
vi.mock("@/lib/auth/session", () => auth);
const service = vi.hoisted(() => ({ openBookingChat: vi.fn(), hideChatMessage: vi.fn(), showChatMessage: vi.fn(), checkChatReport: vi.fn() }));
vi.mock("@/lib/services/chat-moderation", () => service);
const { checkChatReportAction, hideChatMessageAction, openBookingChatAction, showChatMessageAction } = await import("./admin-chat");

const error = vi.spyOn(console, "error").mockImplementation(() => {});
const actor = expect.objectContaining({ userId: "u1" });
const chat = [{ id: "m1", side: "customer", name: "Sita", text: "Hello", sentAt: "2026-12-27T05:00:00.000Z" }];
const signIn = (role: StaffRole) => auth.getSession.mockResolvedValue({ actor: { userId: "u1", role: "admin", staff: { role, cities: [], permissions: ROLE_PERMISSIONS[role] } } });

beforeEach(() => {
  vi.clearAllMocks();
  signIn("ops_agent");
  for (const fn of Object.values(service)) fn.mockResolvedValue(chat);
});

describe("the Chat card's actions", () => {
  it("each answers the chat the service gives back", async () => {
    const ok = { ok: true, messages: chat };
    expect(await openBookingChatAction("b1")).toEqual(ok);
    expect(service.openBookingChat).toHaveBeenCalledWith(actor, "b1");
    expect(await hideChatMessageAction("b1", "m1", "Rude words")).toEqual(ok);
    expect(service.hideChatMessage).toHaveBeenCalledWith(actor, "b1", "m1", "Rude words");
    expect(await showChatMessageAction("b1", "m1")).toEqual(ok);
    expect(service.showChatMessage).toHaveBeenCalledWith(actor, "b1", "m1");
    expect(await checkChatReportAction("b1", "m1")).toEqual(ok);
    expect(service.checkChatReport).toHaveBeenCalledWith(actor, "b1", "m1");
    // Anything but text for an id finds nothing.
    await openBookingChatAction({ id: "b1" });
    expect(service.openBookingChat).toHaveBeenLastCalledWith(actor, "");
  });

  it("finance reads but doesn't moderate; a content editor does neither", async () => {
    signIn("finance");
    expect(await openBookingChatAction("b1")).toMatchObject({ ok: true });
    for (const refused of [await hideChatMessageAction("b1", "m1", "Rude words"), await showChatMessageAction("b1", "m1"), await checkChatReportAction("b1", "m1")]) {
      expect(refused).toEqual({ ok: false, code: "FORBIDDEN" });
    }
    signIn("content_editor");
    expect(await openBookingChatAction("b1")).toEqual({ ok: false, code: "FORBIDDEN" });
    expect(service.openBookingChat).toHaveBeenCalledTimes(1);
    expect(service.hideChatMessage).not.toHaveBeenCalled();
  });

  it("a refusal keeps its code; a crash is logged and generic", async () => {
    service.hideChatMessage.mockRejectedValueOnce(new AppError("NOT_FOUND"));
    expect(await hideChatMessageAction("b1", "m1", "Rude words")).toEqual({ ok: false, code: "NOT_FOUND" });
    expect(error).not.toHaveBeenCalled();
    service.openBookingChat.mockRejectedValueOnce(new Error("db down")).mockRejectedValueOnce("odd");
    expect(await openBookingChatAction("b1")).toEqual({ ok: false, code: "generic" });
    expect(error).toHaveBeenCalledWith("[admin-chat]", "db down");
    expect(await openBookingChatAction("b1")).toEqual({ ok: false, code: "generic" });
    expect(error).toHaveBeenLastCalledWith("[admin-chat]", "odd");
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";
import { ROLE_PERMISSIONS } from "@/lib/auth/permissions";
import { AppError } from "@/lib/errors";

// AC-T12 (09 §7.3): FAQ and testimonial actions expire their list's tag only when the live site changed.

const cache = vi.hoisted(() => ({ updateTag: vi.fn(), refresh: vi.fn() }));
vi.mock("next/cache", () => cache);
const auth = vi.hoisted(() => ({ getSession: vi.fn() }));
vi.mock("@/lib/auth/session", () => auth);
const lists = vi.hoisted(() => ({
  saveFaq: vi.fn(),
  deleteFaq: vi.fn(),
  moveFaq: vi.fn(),
  adoptBuiltinFaqs: vi.fn(),
  saveTestimonial: vi.fn(),
  deleteTestimonial: vi.fn(),
  moveTestimonial: vi.fn(),
}));
vi.mock("@/lib/services/cms-lists", () => lists);
const actions = await import("./admin-cms-lists");

const info = vi.spyOn(console, "info").mockImplementation(() => {});
const error = vi.spyOn(console, "error").mockImplementation(() => {});

beforeEach(() => {
  vi.clearAllMocks();
  auth.getSession.mockResolvedValue({ actor: { userId: "u1", role: "admin", staff: { role: "content_editor", cities: [], permissions: ROLE_PERMISSIONS.content_editor } } });
});

describe("FAQ and testimonial actions", () => {
  it("a live change expires its tag; a draft only refreshes", async () => {
    lists.saveFaq.mockResolvedValue({ id: "f1", updatedAt: "2026-12-13T06:00:00.000Z", tag: "cms:faqs" });
    expect(await actions.saveFaqAction({ x: 1 })).toEqual({ ok: true, value: { id: "f1", updatedAt: "2026-12-13T06:00:00.000Z" } });
    expect(lists.saveFaq).toHaveBeenCalledWith(expect.objectContaining({ userId: "u1" }), { x: 1 });
    expect(cache.updateTag).toHaveBeenCalledWith("cms:faqs");
    expect(info).toHaveBeenCalledWith("[cms] live list changed → expired cache tag cms:faqs");

    lists.saveTestimonial.mockResolvedValue({ id: "t1", updatedAt: "x", tag: null });
    await actions.saveTestimonialAction({});
    expect(cache.updateTag).toHaveBeenCalledTimes(1);
    expect(cache.refresh).toHaveBeenCalledTimes(2);
  });

  it("passes ids and moves through", async () => {
    for (const fn of [lists.deleteFaq, lists.moveFaq, lists.deleteTestimonial, lists.moveTestimonial]) fn.mockResolvedValue({ tag: "cms:testimonials" });
    lists.adoptBuiltinFaqs.mockResolvedValue({ count: 13, tag: "cms:faqs" });
    await actions.deleteFaqAction("f1");
    await actions.moveFaqAction({ id: "f1", direction: "up" });
    await actions.deleteTestimonialAction("t1");
    await actions.moveTestimonialAction({ id: "t1", direction: "down" });
    expect(await actions.adoptBuiltinFaqsAction()).toEqual({ ok: true, value: { count: 13 } });
    expect(lists.deleteFaq).toHaveBeenCalledWith(expect.anything(), "f1");
    expect(lists.moveFaq).toHaveBeenCalledWith(expect.anything(), { id: "f1", direction: "up" });
    expect(lists.deleteTestimonial).toHaveBeenCalledWith(expect.anything(), "t1");
    expect(lists.moveTestimonial).toHaveBeenCalledWith(expect.anything(), { id: "t1", direction: "down" });
    expect(cache.updateTag).toHaveBeenCalledTimes(5);
  });

  it("refusals come back as codes (incomplete with the fields); a crash is logged", async () => {
    lists.saveFaq.mockRejectedValueOnce(new AppError("CONTENT_INCOMPLETE", "qHi,showOn"));
    expect(await actions.saveFaqAction({})).toEqual({ ok: false, code: "CONTENT_INCOMPLETE", detail: "qHi,showOn" });
    lists.saveFaq.mockRejectedValueOnce(new AppError("CONTENT_CHANGED"));
    expect(await actions.saveFaqAction({})).toEqual({ ok: false, code: "CONTENT_CHANGED" });
    lists.deleteFaq.mockRejectedValueOnce(new Error("db down"));
    expect(await actions.deleteFaqAction("f1")).toEqual({ ok: false, code: "VALIDATION" });
    expect(error).toHaveBeenCalled();
    expect(cache.refresh).not.toHaveBeenCalled();
  });

  it("staff without cms.edit are refused before the service", async () => {
    auth.getSession.mockResolvedValue({ actor: { userId: "u2", role: "admin", staff: { role: "finance", cities: [], permissions: ROLE_PERMISSIONS.finance } } });
    expect(await actions.saveFaqAction({})).toEqual({ ok: false, code: "FORBIDDEN" });
    expect(await actions.adoptBuiltinFaqsAction()).toEqual({ ok: false, code: "FORBIDDEN" });
    expect(lists.saveFaq).not.toHaveBeenCalled();
  });
});

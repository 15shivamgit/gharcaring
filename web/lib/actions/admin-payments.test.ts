import { beforeEach, describe, expect, it, vi } from "vitest";
import { ROLE_PERMISSIONS } from "@/lib/auth/permissions";
import { AppError } from "@/lib/errors";

// AC-T15 (09 §6.5): the finance CSV actions read the page's query again and turn errors into codes.

const auth = vi.hoisted(() => ({ getSession: vi.fn() }));
vi.mock("@/lib/auth/session", () => auth);
const exportsMock = vi.hoisted(() => ({ exportPayments: vi.fn(), exportGstMonth: vi.fn() }));
vi.mock("@/lib/export/payments", () => exportsMock);
const actions = await import("./admin-payments");

const error = vi.spyOn(console, "error").mockImplementation(() => {});
const file = { filename: "f.csv", csv: "x", rows: 1, capped: false };

beforeEach(() => {
  vi.clearAllMocks();
  auth.getSession.mockResolvedValue({ actor: { userId: "u1", role: "admin", staff: { role: "finance", cities: [], permissions: ROLE_PERMISSIONS.finance } } });
});

describe("finance export actions", () => {
  it("payments: the filters are parsed again from the query", async () => {
    exportsMock.exportPayments.mockResolvedValue(file);
    expect(await actions.exportPaymentsAction({ q: "pay_A1", method: "cheque" })).toEqual({ ok: true, ...file });
    expect(exportsMock.exportPayments).toHaveBeenCalledWith(expect.objectContaining({ userId: "u1" }), expect.objectContaining({ q: "pay_A1", method: null }));
    await actions.exportPaymentsAction(null);
    expect(exportsMock.exportPayments.mock.calls[1]![1]).toMatchObject({ q: "" });
  });

  it("GST: a bad month is this month", async () => {
    exportsMock.exportGstMonth.mockResolvedValue(file);
    expect(await actions.exportGstAction({ month: "2026-11" })).toEqual({ ok: true, ...file });
    expect(exportsMock.exportGstMonth).toHaveBeenCalledWith(expect.anything(), "2026-11");
    await actions.exportGstAction({ month: "x" });
    expect(exportsMock.exportGstMonth.mock.calls[1]![1]).toMatch(/^\d{4}-\d{2}$/);
  });

  it("a refusal is its code; a crash is logged as generic", async () => {
    exportsMock.exportPayments.mockRejectedValueOnce(new AppError("FORBIDDEN"));
    expect(await actions.exportPaymentsAction({})).toEqual({ ok: false, code: "FORBIDDEN" });
    exportsMock.exportGstMonth.mockRejectedValueOnce(new Error("db down"));
    expect(await actions.exportGstAction({})).toEqual({ ok: false, code: "generic" });
    exportsMock.exportGstMonth.mockRejectedValueOnce("odd");
    expect(await actions.exportGstAction({})).toEqual({ ok: false, code: "generic" });
    expect(error).toHaveBeenCalledWith("[admin-payments] gst export", "db down");
    expect(error).toHaveBeenCalledWith("[admin-payments] gst export", "odd");
  });

  it("without payment.view: refused before any work", async () => {
    auth.getSession.mockResolvedValue({ actor: { userId: "u2", role: "admin", staff: { role: "content_editor", cities: [], permissions: ROLE_PERMISSIONS.content_editor } } });
    expect(await actions.exportPaymentsAction({})).toEqual({ ok: false, code: "FORBIDDEN" });
    expect(exportsMock.exportPayments).not.toHaveBeenCalled();
  });
});

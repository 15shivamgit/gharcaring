import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Actor } from "@/lib/auth/actor";
import { ROLE_PERMISSIONS } from "@/lib/auth/permissions";
import type { InvoiceDetails } from "@/lib/invoices/details";
import type { PaymentFilters } from "@/lib/payments/admin-filters";

// AC-T15 (09 §6.5): the payments and GST-month CSVs' columns and audit; the queries are covered by test:db (456).

const data = vi.hoisted(() => ({ paymentRowsForExport: vi.fn(), invoicesForGstExport: vi.fn() }));
const audit = vi.hoisted(() => ({ writeAudit: vi.fn() }));
vi.mock("@/lib/data/admin-payments", () => data);
vi.mock("@/lib/data/bookings", () => ({}));
vi.mock("@/lib/services/audit", () => audit);
vi.mock("@/lib/db/client", () => ({ requireDb: () => "db" }));
const { exportPayments, exportGstMonth, linesByKind, PLACE_OF_SUPPLY } = await import("./payments");
const { EXPORT_ROW_CAP } = await import("./bookings");

const actor: Actor = { userId: "u1", role: "admin", staff: { role: "finance", cities: [], permissions: ROLE_PERMISSIONS.finance } };
const filters: PaymentFilters = { q: "", search: null, method: null, status: null, from: "2026-12-01", to: "2026-12-13" };
const payment = {
  id: "p1",
  bookingId: "b1",
  bookingCode: "GC2612-00042",
  city: "Patna",
  method: "razorpay",
  paidTo: "company",
  status: "captured",
  amountPaise: 150_000,
  refundedPaise: 50_000,
  razorpayOrderId: "order_A1",
  razorpayPaymentId: "pay_A1",
  invoiceNumber: "GC/INV/2026-27/00001",
  createdAt: new Date("2026-12-10T08:00:00Z"),
  capturedAt: new Date("2026-12-10T08:01:00Z"),
  canRefund: true,
};

beforeEach(() => vi.clearAllMocks());

describe("exportPayments", () => {
  it("one line per payment: IST times, rupees, ids, invoice; no customer data; audited with the filters", async () => {
    data.paymentRowsForExport.mockResolvedValue([
      payment,
      { ...payment, id: "p2", city: null, method: "cash", paidTo: "mechanic", refundedPaise: 0, razorpayOrderId: null, razorpayPaymentId: null, invoiceNumber: null, capturedAt: null },
    ]);
    const out = await exportPayments(actor, filters);
    expect(data.paymentRowsForExport).toHaveBeenCalledWith(actor, filters, EXPORT_ROW_CAP + 1);
    expect(out.csv.replace(/^﻿/, "").split("\r\n")).toEqual([
      "payment_id,created_ist,received_ist,booking_code,city,method,paid_to,status,amount_inr,refunded_inr,razorpay_order_id,razorpay_payment_id,invoice_no",
      "p1,2026-12-10 13:30,2026-12-10 13:31,GC2612-00042,Patna,razorpay,company,captured,1500.00,500.00,order_A1,pay_A1,GC/INV/2026-27/00001",
      "p2,2026-12-10 13:30,,GC2612-00042,,cash,mechanic,captured,1500.00,0.00,,,",
      "",
    ]);
    expect(out).toMatchObject({ filename: "gharcare-payments-2026-12-01-to-2026-12-13.csv", rows: 2, capped: false });
    expect(audit.writeAudit).toHaveBeenCalledWith("db", actor, {
      action: "payment.export",
      targetTable: "payments",
      payload: { q: null, method: null, status: null, from: "2026-12-01", to: "2026-12-13", rows: 2 },
    });
  });

  it("a search names the file 'search'; over the cap is cut and says so", async () => {
    data.paymentRowsForExport.mockResolvedValue(Array.from({ length: EXPORT_ROW_CAP + 1 }, () => payment));
    const out = await exportPayments(actor, { ...filters, q: "pay_A1", search: { kind: "payment_id", value: "pay_A1" } });
    expect(out).toMatchObject({ filename: "gharcare-payments-search.csv", rows: EXPORT_ROW_CAP, capped: true });
    expect(audit.writeAudit.mock.calls[0]![2].payload).toMatchObject({ q: "pay_A1", rows: EXPORT_ROW_CAP });
  });
});

const details = (lines: InvoiceDetails["lines"], gstin = ""): InvoiceDetails => ({
  seller: { name: "GharCare", address: "Patna", gstin, phone: "" },
  bookingCode: "GC2612-00042",
  service: { en: "AC repair", hi: "एसी रिपेयर" },
  completedAt: null,
  lines,
  payment: { method: "razorpay", paidTo: "company", paidAt: "2026-12-10T08:01:00.000Z" },
  warrantyDays: 30,
});
const line = (kind: InvoiceDetails["lines"][number]["kind"], amount: number) => ({ kind, label: null, text: null, amount_paise: amount });

describe("exportGstMonth", () => {
  it("lines added up by kind, no tax before GST registration, place of supply Bihar; audited", async () => {
    data.invoicesForGstExport.mockResolvedValue([
      {
        number: "GC/INV/2026-27/00001",
        issuedAt: new Date("2026-11-30T19:00:00Z"), // 1 Dec, 00:30 IST
        bookingCode: "GC2612-00042",
        amountPaise: 229_900,
        details: details([line("inspection", 19_900), line("part", 150_000), line("part", 10_000), line("labour", 50_000)]),
        refundedPaise: 50_000,
      },
      {
        number: "GC/INV/2026-27/00002",
        issuedAt: new Date("2026-12-05T08:00:00Z"),
        bookingCode: "GC2612-00050",
        amountPaise: 4_900,
        details: details([line("late_cancel", 4_900)], "10ABCDE1234F1Z5"),
        refundedPaise: 0,
      },
    ]);
    const out = await exportGstMonth(actor, "2026-12");
    expect(data.invoicesForGstExport).toHaveBeenCalledWith(actor, "2026-12", EXPORT_ROW_CAP + 1);
    expect(out.csv.replace(/^﻿/, "").split("\r\n")).toEqual([
      "invoice_no,invoice_date,booking_code,service,place_of_supply,seller_gstin,inspection_inr,parts_inr,labour_inr,repair_inr,late_cancel_inr,discount_inr,taxable_value_inr,cgst_inr,sgst_inr,igst_inr,total_inr,payment_method,paid_to,refunded_inr",
      `GC/INV/2026-27/00001,2026-12-01,GC2612-00042,AC repair,${PLACE_OF_SUPPLY},,199.00,1600.00,500.00,0.00,0.00,0.00,2299.00,0.00,0.00,0.00,2299.00,razorpay,company,500.00`,
      `GC/INV/2026-27/00002,2026-12-05,GC2612-00050,AC repair,${PLACE_OF_SUPPLY},10ABCDE1234F1Z5,0.00,0.00,0.00,0.00,49.00,0.00,49.00,0.00,0.00,0.00,49.00,razorpay,company,0.00`,
      "",
    ]);
    expect(out).toMatchObject({ filename: "gharcare-gst-2026-12.csv", rows: 2, capped: false });
    expect(audit.writeAudit).toHaveBeenCalledWith("db", actor, { action: "invoice.export", targetTable: "invoices", payload: { month: "2026-12", rows: 2 } });
  });

  it("over the cap is cut and says so", async () => {
    const row = { number: "n", issuedAt: new Date(), bookingCode: "c", amountPaise: 1, details: details([line("repair", 1)]), refundedPaise: 0 };
    data.invoicesForGstExport.mockResolvedValue(Array.from({ length: EXPORT_ROW_CAP + 1 }, () => row));
    expect(await exportGstMonth(actor, "2026-11")).toMatchObject({ rows: EXPORT_ROW_CAP, capped: true });
  });

  it("linesByKind starts every kind at zero; a coupon's discount is its own column (P9-T01)", () => {
    expect(linesByKind([line("repair", 5)])).toEqual({ inspection: 0, part: 0, labour: 0, repair: 5, late_cancel: 0, discount: 0 });
    expect(linesByKind([line("inspection", 19_900), line("discount", 5_000)])).toMatchObject({ inspection: 19_900, discount: 5_000 });
  });
});

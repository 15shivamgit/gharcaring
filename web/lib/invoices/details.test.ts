import { describe, expect, it } from "vitest";
import {
  buildInvoiceDetails,
  financialYearOf,
  formatInvoiceNumber,
  INVOICE_NUMBER,
  INVOICE_TEMPLATE_VERSION,
  invoiceCachePath,
  invoiceDetails,
  invoiceFileName,
  linesTotal,
  type InvoiceSource,
} from "./details";

const source = (over: Partial<InvoiceSource> = {}): InvoiceSource => ({
  seller: { name: "GharCare", address: "Boring Road, Patna 800001", gstin: "", phone: "+919876543210" },
  bookingCode: "GC2612-00042",
  service: { en: "AC repair", hi: "एसी रिपेयर" },
  completedAt: new Date("2026-12-10T08:00:00Z"),
  inspectionFeePaise: 19_900,
  cancellationFeePaise: 0,
  approvedEstimatePaise: null,
  estimateItems: null,
  rateCard: [{ key: "gas_refill", en: "Gas refill", hi: "गैस रिफ़िल" }],
  payment: { method: "cash", paidTo: "mechanic", amountPaise: 19_900, paidAt: new Date("2026-12-10T08:05:00Z") },
  warrantyDays: 30,
  ...over,
});

describe("invoice numbers", () => {
  it("uses the Indian financial year of the IST date", () => {
    expect(financialYearOf(new Date("2026-12-13T10:00:00Z"))).toBe("2026-27");
    expect(financialYearOf(new Date("2027-03-31T18:29:00Z"))).toBe("2026-27"); // 31 Mar 23:59 IST
    expect(financialYearOf(new Date("2027-03-31T18:30:00Z"))).toBe("2027-28"); // 1 Apr 00:00 IST
    expect(financialYearOf(new Date("2099-06-01T00:00:00Z"))).toBe("2099-00");
  });

  it("formats GC/INV/<FY>/<5 digits> and refuses bad parts", () => {
    expect(formatInvoiceNumber("2026-27", 1)).toBe("GC/INV/2026-27/00001");
    expect(formatInvoiceNumber("2026-27", 123_456)).toBe("GC/INV/2026-27/123456");
    expect(INVOICE_NUMBER.test(formatInvoiceNumber("2026-27", 42))).toBe(true);
    expect(() => formatInvoiceNumber("2026", 1)).toThrow();
    expect(() => formatInvoiceNumber("2026-27", 0)).toThrow();
    expect(() => formatInvoiceNumber("2026-27", 1.5)).toThrow();
  });

  it("names the file and its cache path from server values", () => {
    expect(invoiceFileName("GC/INV/2026-27/00001")).toBe("GC-INV-2026-27-00001.pdf");
    expect(invoiceCachePath("b1", "i1", "hi")).toBe(`invoices/b1/i1-v${INVOICE_TEMPLATE_VERSION}-hi.pdf`);
  });
});

describe("buildInvoiceDetails", () => {
  it("an inspection-only booking: one line, frozen seller and payment", () => {
    const d = buildInvoiceDetails(source());
    expect(d.lines).toEqual([{ kind: "inspection", label: null, text: null, amount_paise: 19_900 }]);
    expect(d.seller.phone).toBe("+919876543210");
    expect(d.payment).toEqual({ method: "cash", paidTo: "mechanic", paidAt: "2026-12-10T08:05:00.000Z" });
    expect(d.completedAt).toBe("2026-12-10T08:00:00.000Z");
    expect(invoiceDetails.parse(d)).toEqual(d);
    // P9-T09: a plan visit's ₹0 visit-fee line names the plan's receipt.
    const plan = buildInvoiceDetails(source({ inspectionFeePaise: 0, planReceipt: "GCP-2E3F4A5B", payment: { method: "cash", paidTo: "mechanic", amountPaise: 0, paidAt: new Date() } }));
    expect(plan.lines).toEqual([{ kind: "inspection", label: null, text: "GCP-2E3F4A5B", amount_paise: 0 }]);
  });

  it("estimate lines take rate-card names in both languages, custom ones keep their text; a late-cancel fee is its own line", () => {
    const d = buildInvoiceDetails(
      source({
        cancellationFeePaise: 4_900,
        completedAt: null,
        approvedEstimatePaise: 210_000,
        estimateItems: [
          { kind: "part", name: "Gas refill", amount_paise: 150_000, key: "gas_refill" },
          { kind: "labour", name: "Fitting the new coil", amount_paise: 50_000, key: null },
          { kind: "labour", name: "Old item", amount_paise: 10_000, key: "gone_from_card" },
        ],
        payment: { method: "razorpay", paidTo: "company", amountPaise: 234_800, paidAt: new Date("2026-12-10T09:00:00Z") },
      }),
    );
    expect(d.lines.map((l) => [l.kind, l.label?.hi ?? l.text, l.amount_paise])).toEqual([
      ["inspection", null, 19_900],
      ["part", "गैस रिफ़िल", 150_000],
      ["labour", "Fitting the new coil", 50_000],
      ["labour", "Old item", 10_000],
      ["late_cancel", null, 4_900],
    ]);
    expect(d.completedAt).toBeNull();
  });

  it("one repair line when the estimate's lines are missing or don't add up to the approved amount", () => {
    const pay = { method: "cash" as const, paidTo: "mechanic" as const, amountPaise: 119_900, paidAt: new Date() };
    const repair = { kind: "repair", label: null, text: null, amount_paise: 100_000 };
    expect(buildInvoiceDetails(source({ approvedEstimatePaise: 100_000, payment: pay })).lines[1]).toEqual(repair);
    const wrong = [{ kind: "part" as const, name: "Valve", amount_paise: 90_000, key: null }];
    expect(buildInvoiceDetails(source({ approvedEstimatePaise: 100_000, estimateItems: wrong, payment: pay })).lines).toEqual([expect.objectContaining({ kind: "inspection" }), repair]);
    // An approved 0 adds no line.
    expect(buildInvoiceDetails(source({ approvedEstimatePaise: 0 })).lines).toHaveLength(1);
  });

  it("a cancelled booking (P7-T08): only its late-cancel fee, no job date, no repair lines", () => {
    const d = buildInvoiceDetails(
      source({
        cancelled: true,
        cancellationFeePaise: 4_900,
        approvedEstimatePaise: 10_000,
        estimateItems: [{ kind: "labour", name: "Fix", amount_paise: 10_000, key: null }],
        payment: { method: "razorpay", paidTo: "company", amountPaise: 4_900, paidAt: new Date("2026-12-10T08:05:00Z") },
      }),
    );
    expect(d.lines).toEqual([{ kind: "late_cancel", label: null, text: null, amount_paise: 4_900 }]);
    expect(d.completedAt).toBeNull();
  });

  it("a coupon (P9-T01): a discount line with its code, taken off the total; none on a cancelled booking", () => {
    const paid = (amountPaise: number) => ({ method: "cash" as const, paidTo: "mechanic" as const, amountPaise, paidAt: new Date("2026-12-10T08:05:00Z") });
    const d = buildInvoiceDetails(source({ discountPaise: 5_000, couponCode: "SAVE50", payment: paid(14_900) }));
    expect(d.lines.at(-1)).toEqual({ kind: "discount", label: null, text: "SAVE50", amount_paise: 5_000 });
    expect(linesTotal(d.lines)).toBe(14_900);
    expect(buildInvoiceDetails(source({ discountPaise: 5_000, payment: paid(14_900) })).lines.at(-1)?.text).toBeNull();
    const cancelled = buildInvoiceDetails(source({ cancelled: true, cancellationFeePaise: 4_900, discountPaise: 5_000, couponCode: "SAVE50", payment: paid(4_900) }));
    expect(cancelled.lines.map((l) => l.kind)).toEqual(["late_cancel"]);
  });

  it("refuses lines that don't add up to the money received", () => {
    expect(() => buildInvoiceDetails(source({ payment: { method: "cash", paidTo: "mechanic", amountPaise: 20_000, paidAt: new Date() } }))).toThrow(/≠ payment/);
  });
});

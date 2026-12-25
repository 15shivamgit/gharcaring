import { describe, expect, it } from "vitest";
import en from "@/messages/en.json";
import hi from "@/messages/hi.json";
import type { Messages } from "@/lib/i18n/messages";
import { buildInvoiceDetails, type InvoiceSource } from "./details";
import { addressLines, buildInvoiceView, type InvoiceDocument, type InvoiceMessages } from "./view";

const msgs = (m: Messages): InvoiceMessages => ({ invoice: m.invoice, payment: m.bookings.payment, estimate: m.estimate });
const EN = msgs(en);
const HI = msgs(hi as Messages);

const address = { label: "Home", line1: "12, Kankarbagh Main Road", area: "Kankarbagh", landmark: "Near Durga Mandir", city: "Patna", pincode: "800020" };

function invoice(over: Partial<InvoiceSource> = {}, doc: Partial<InvoiceDocument> = {}): InvoiceDocument {
  const details = buildInvoiceDetails({
    seller: { name: "GharCare", address: "Boring Road, Patna", gstin: "10ABCDE1234F1Z5", phone: "+919876543210" },
    bookingCode: "GC2612-00042",
    service: { en: "AC repair", hi: "एसी रिपेयर" },
    completedAt: new Date("2026-12-10T08:00:00Z"),
    inspectionFeePaise: 19_900,
    cancellationFeePaise: 0,
    approvedEstimatePaise: 200_000,
    estimateItems: [
      { kind: "part", name: "Gas refill", amount_paise: 150_000, key: "gas_refill" },
      { kind: "labour", name: "Coil fitting", amount_paise: 50_000, key: null },
    ],
    rateCard: [{ key: "gas_refill", en: "Gas refill", hi: "गैस रिफ़िल" }],
    payment: { method: "cash", paidTo: "mechanic", amountPaise: 219_900, paidAt: new Date("2026-12-10T08:05:00Z") },
    warrantyDays: 30,
    ...over,
  });
  return { number: "GC/INV/2026-27/00001", issuedAt: new Date("2026-12-10T08:05:00Z"), details, customer: { name: "Rahul Kumar", address }, ...doc };
}

describe("buildInvoiceView", () => {
  it("a plan visit's visit-fee line names the plan (P9-T09)", () => {
    const over = { inspectionFeePaise: 0, planReceipt: "GCP-2E3F4A5B", payment: { method: "cash" as const, paidTo: "mechanic" as const, amountPaise: 200_000, paidAt: new Date("2026-12-10T08:05:00Z") } };
    expect(buildInvoiceView(invoice(over), "en", EN).table.rows[0]).toEqual({ text: "Visit fee (plan GCP-2E3F4A5B)", amount: "₹0" });
    expect(buildInvoiceView(invoice(over), "hi", HI).table.rows[0]).toEqual({ text: "विज़िट फ़ीस (प्लान GCP-2E3F4A5B)", amount: "₹0" });
  });

  it("English: seller, meta, billed to, lines, total, payment and the labour warranty", () => {
    const v = buildInvoiceView(invoice(), "en", EN);
    expect(v.lang).toBe("en-IN");
    expect(v.title).toBe("Invoice");
    expect(v.seller).toEqual({ name: "GharCare", lines: ["Boring Road, Patna", "Phone: +919876543210", "GSTIN: 10ABCDE1234F1Z5"] });
    expect(v.meta).toEqual([
      ["Invoice no.", "GC/INV/2026-27/00001"],
      ["Date", "10 Dec 2026"],
    ]);
    expect(v.billedTo).toEqual({ label: "Billed to", name: "Rahul Kumar", lines: ["12, Kankarbagh Main Road", "Kankarbagh", "Near Durga Mandir", "Patna 800020"] });
    expect(v.booking).toEqual([
      ["Booking ID", "GC2612-00042"],
      ["Service", "AC repair"],
      ["Job done on", "10 Dec 2026"],
    ]);
    expect(v.table.rows).toEqual([
      { text: "Inspection fee", amount: "₹199" },
      { text: "Gas refill · Part", amount: "₹1,500" },
      { text: "Coil fitting · Labour", amount: "₹500" },
    ]);
    expect(v.total).toEqual({ label: "Total paid", amount: "₹2,199" });
    expect(v.payment.value).toMatch(/^Paid in cash · 10 Dec 2026/);
    expect(v.warranty).toBe("Labour warranty: 30 days from the job date, until Sat, 9 Jan.");
    expect(v.footer).toHaveLength(2);
  });

  it("Hindi: Hindi words and rate-card names, the same numbers", () => {
    const v = buildInvoiceView(invoice(), "hi", HI);
    expect(v.lang).toBe("hi-IN");
    expect(v.title).toBe("इनवॉइस");
    expect(v.table.rows.map((r) => r.text)).toEqual(["जाँच शुल्क", "गैस रिफ़िल · पार्ट", "Coil fitting · मज़दूरी"]);
    expect(v.total.amount).toBe("₹2,199");
    expect(v.booking[1]).toEqual(["सेवा", "एसी रिपेयर"]);
    expect(v.warranty).toContain("30 दिन");
  });

  it("no warranty without labour, a fallback name, an empty seller block and every payment method", () => {
    const base = { estimateItems: null, approvedEstimatePaise: null, payment: { method: "razorpay" as const, paidTo: "company" as const, amountPaise: 19_900, paidAt: new Date("2026-12-10T08:05:00Z") } };
    const v = buildInvoiceView(
      invoice({ ...base, seller: { name: "GharCare", address: "", gstin: "", phone: "" }, completedAt: null }, { customer: { name: "  ", address: { ...address, landmark: null } } }),
      "en",
      EN,
    );
    expect(v.warranty).toBeNull();
    expect(v.seller.lines).toEqual([]);
    expect(v.billedTo.name).toBe("Customer");
    expect(v.billedTo.lines).toEqual(["12, Kankarbagh Main Road", "Kankarbagh", "Patna 800020"]);
    expect(v.booking.map(([label]) => label)).toEqual(["Booking ID", "Service"]);
    expect(v.payment.value).toMatch(/^Paid online/);

    const upi = (paidTo: "company" | "mechanic") =>
      buildInvoiceView(invoice({ ...base, payment: { ...base.payment, method: "upi_direct", paidTo } }), "en", EN).payment.value;
    expect(upi("company")).toMatch(/^Paid by UPI to GharCare/);
    expect(upi("mechanic")).toMatch(/^Paid by UPI to the technician/);
    expect(buildInvoiceView(invoice({ warrantyDays: 0 }), "en", EN).warranty).toBeNull();
  });

  it("a repair line reads 'Repair' and carries the labour warranty", () => {
    const v = buildInvoiceView(invoice({ estimateItems: null }), "hi", HI);
    expect(v.table.rows[1]).toEqual({ text: "रिपेयर", amount: "₹2,000" });
    expect(v.warranty).not.toBeNull();
  });

  it("late-cancel line and a null customer name", () => {
    const v = buildInvoiceView(
      invoice({ estimateItems: null, approvedEstimatePaise: null, cancellationFeePaise: 4_900, payment: { method: "cash", paidTo: "mechanic", amountPaise: 24_800, paidAt: new Date() } }, { customer: { name: null, address } }),
      "en",
      EN,
    );
    expect(v.table.rows.at(-1)).toEqual({ text: "Late-cancel fee (an earlier booking)", amount: "₹49" });
    expect(v.billedTo.name).toBe("Customer");
    // P9-T01: a coupon's line shows its code and a minus; the total is what was paid.
    const paid = { method: "cash" as const, paidTo: "mechanic" as const, amountPaise: 209_900, paidAt: new Date() };
    const withCode = buildInvoiceView(invoice({ discountPaise: 10_000, couponCode: "SAVE100", payment: paid }), "en", EN);
    expect(withCode.table.rows.at(-1)).toEqual({ text: "Discount (SAVE100)", amount: "−₹100" });
    expect(withCode.total.amount).toBe("₹2,099");
    expect(buildInvoiceView(invoice({ discountPaise: 10_000, payment: paid }), "hi", HI).table.rows.at(-1)).toEqual({ text: "छूट", amount: "−₹100" });
    expect(addressLines({ ...address, area: " ", pincode: "" })).toEqual(["12, Kankarbagh Main Road", "Near Durga Mandir", "Patna"]);
  });
});

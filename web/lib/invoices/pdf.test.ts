// @vitest-environment node
import { writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import en from "@/messages/en.json";
import hi from "@/messages/hi.json";
import type { Messages } from "@/lib/i18n/messages";
import { buildInvoiceDetails } from "./details";
import { renderInvoicePdf } from "./pdf";
import { buildInvoiceView, type InvoiceDocument } from "./view";

/*
 * Renders real invoices (ADR-034). The Done-when: Hindi and English with embedded fonts, under
 * 200 KB. INVOICE_PDF_OUT=<dir> also writes them out to look at.
 */

const NUMBER = "GC/INV/2026-27/00001";

function doc(items: number): InvoiceDocument {
  const estimateItems = Array.from({ length: items }, (_, i) => ({
    kind: i % 2 ? ("labour" as const) : ("part" as const),
    name: i === 1 ? "कंप्रेसर की वायरिंग ठीक करना (Compressor wiring)" : `Item ${i + 1}`,
    amount_paise: 25_000,
    key: i === 0 ? "gas_refill" : null,
  }));
  const details = buildInvoiceDetails({
    seller: { name: "GharCare", address: "2nd floor, Shanti Complex, Boring Road, Patna, Bihar 800001", gstin: "10ABCDE1234F1Z5", phone: "+919876543210" },
    bookingCode: "GC2612-00042",
    service: { en: "AC repair", hi: "एसी रिपेयर" },
    completedAt: new Date("2026-12-10T08:00:00Z"),
    inspectionFeePaise: 19_900,
    cancellationFeePaise: 4_900,
    approvedEstimatePaise: items * 25_000,
    estimateItems,
    rateCard: [{ key: "gas_refill", en: "Gas refill (Split AC 1.5 ton)", hi: "गैस रिफ़िल (स्प्लिट एसी 1.5 टन)" }],
    payment: { method: "upi_direct", paidTo: "company", amountPaise: 24_800 + items * 25_000, paidAt: new Date("2026-12-10T08:05:00Z") },
    warrantyDays: 30,
  });
  return {
    number: NUMBER,
    issuedAt: new Date("2026-12-10T08:05:00Z"),
    details,
    customer: {
      name: "राहुल कुमार (Rahul Kumar)",
      address: { label: "Home", line1: "Flat 4B, श्री कृष्णा अपार्टमेंट, Kankarbagh Main Road", area: "Kankarbagh", landmark: "दुर्गा मंदिर के पास", city: "Patna", pincode: "800020" },
    },
  };
}

async function render(locale: "en" | "hi", items: number): Promise<Buffer> {
  const m = (locale === "hi" ? hi : en) as Messages;
  const view = buildInvoiceView(doc(items), locale, { invoice: m.invoice, payment: m.bookings.payment, estimate: m.estimate });
  const pdf = await renderInvoicePdf(view, NUMBER);
  if (process.env.INVOICE_PDF_OUT) writeFileSync(path.join(process.env.INVOICE_PDF_OUT, `invoice-${locale}-${items}.pdf`), pdf);
  return pdf;
}

const pages = (pdf: Buffer) => pdf.toString("latin1").match(/\/Type \/Page\b/g)?.length ?? 0;
const fonts = (pdf: Buffer) => [...new Set(pdf.toString("latin1").match(/\/BaseFont \/[A-Z]{6}\+[\w-]+/g)?.map((f) => f.split("+")[1]))].sort();

describe("renderInvoicePdf", () => {
  it.each(["en", "hi"] as const)("%s: one A4 page with both fonts embedded as subsets, well under 200 KB", async (locale) => {
    const pdf = await render(locale, 4);
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    expect(pdf.byteLength).toBeLessThan(200 * 1024);
    expect(pages(pdf)).toBe(1);
    expect(fonts(pdf)).toEqual(["NotoSans-Bold", "NotoSans-Regular", "NotoSansDevanagari-Bold", "NotoSansDevanagari-Regular"]);
  });

  it("an inspection-only invoice (no labour, so no warranty line) is one small page", async () => {
    const pdf = await render("en", 0);
    expect(pages(pdf)).toBe(1);
    expect(pdf.byteLength).toBeLessThan(200 * 1024);
  });

  it("a 20-item estimate flows onto a second page and stays small", async () => {
    const pdf = await render("hi", 20);
    expect(pages(pdf)).toBe(2);
    expect(pdf.byteLength).toBeLessThan(200 * 1024);
  });
});

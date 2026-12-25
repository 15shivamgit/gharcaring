import { z } from "zod";
import { paymentMethods, paymentPayees } from "@/lib/db/schema/enums";
import { todayIST } from "@/lib/utils/dates";

/*
 * Invoice rules (P7-T07, FR-C-20, 03-data-model §invoices). Pure: numbering by Indian financial
 * year, the frozen `details` saved with each invoice and the lines built from a paid booking.
 */

export const INVOICE_NUMBER = /^GC\/INV\/\d{4}-\d{2}\/\d{5,}$/;

/** Bump when the PDF layout changes: cached PDFs carry it in their name, so they are made again. */
export const INVOICE_TEMPLATE_VERSION = 1;

/** "2026-27" for 1 Apr 2026 – 31 Mar 2027, by the India date of `at`. */
export function financialYearOf(at: Date): string {
  const [year, month] = todayIST(at).split("-").map(Number) as [number, number];
  const start = month >= 4 ? year : year - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, "0")}`;
}

export function formatInvoiceNumber(financialYear: string, seq: number): string {
  if (!/^\d{4}-\d{2}$/.test(financialYear) || !Number.isInteger(seq) || seq < 1) {
    throw new Error(`Invalid invoice number parts ${financialYear}/${seq}`);
  }
  return `GC/INV/${financialYear}/${String(seq).padStart(5, "0")}`;
}

/** GC/INV/2026-27/00001 → GC-INV-2026-27-00001.pdf */
export function invoiceFileName(number: string): string {
  return `${number.replaceAll("/", "-")}.pdf`;
}

/** Where a made PDF is cached, relative to UPLOADS_DIR (03 §6). Built from server ids only. */
export function invoiceCachePath(bookingId: string, invoiceId: string, locale: "en" | "hi"): string {
  return `invoices/${bookingId}/${invoiceId}-v${INVOICE_TEMPLATE_VERSION}-${locale}.pdf`;
}

const localized = z.object({ en: z.string(), hi: z.string() }).strict();
const paise = z.number().int().min(0);

// `repair`: the approved repair amount as one line, when its estimate lines can't be found or don't add up to it.
// `discount`: a coupon's discount (P9-T01, 06 §17) — its amount is taken off the total; `text` = the code.
export const invoiceLineKinds = ["inspection", "part", "labour", "repair", "late_cancel", "discount"] as const;

export const invoiceDetails = z
  .object({
    seller: z
      .object({ name: z.string().min(1), address: z.string(), gstin: z.string(), phone: z.string() })
      .strict(),
    bookingCode: z.string().min(1),
    service: localized,
    completedAt: z.iso.datetime().nullable(),
    lines: z
      .array(
        z
          .object({
            kind: z.enum(invoiceLineKinds),
            // The rate-card name in both languages; null = the technician's own text (or a fixed label).
            label: localized.nullable(),
            text: z.string().nullable(),
            amount_paise: paise,
          })
          .strict(),
      )
      .min(1),
    payment: z
      .object({ method: z.enum(paymentMethods), paidTo: z.enum(paymentPayees), paidAt: z.iso.datetime() })
      .strict(),
    warrantyDays: z.number().int().min(0),
  })
  .strict();

export type InvoiceDetails = z.infer<typeof invoiceDetails>;
export type InvoiceLine = InvoiceDetails["lines"][number];

/** What the lines add up to: every line, less a discount line. */
export function linesTotal(lines: readonly InvoiceLine[]): number {
  return lines.reduce((sum, l) => sum + (l.kind === "discount" ? -l.amount_paise : l.amount_paise), 0);
}

export type InvoiceSource = {
  seller: InvoiceDetails["seller"];
  bookingCode: string;
  service: { en: string; hi: string };
  completedAt: Date | null;
  /** A cancelled booking: only its late-cancel fee is billed (P7-T08, 06 §7). */
  cancelled?: boolean;
  inspectionFeePaise: number;
  cancellationFeePaise: number;
  /** The approved repair amount on the booking (null: no approved estimate). */
  approvedEstimatePaise: number | null;
  /** The approved estimate's items, or null when there was none (or it was rejected). */
  estimateItems: { kind: "part" | "labour"; name: string; amount_paise: number; key: string | null }[] | null;
  rateCard: { key: string; en: string; hi: string }[];
  /** A coupon's discount on the bill and its code (P9-T01); 0 / null without one. */
  discountPaise?: number;
  couponCode?: string | null;
  /** A plan visit's receipt number GCP-… (P9-T09): the ₹0 visit-fee line names the plan. */
  planReceipt?: string | null;
  payment: { method: InvoiceDetails["payment"]["method"]; paidTo: InvoiceDetails["payment"]["paidTo"]; amountPaise: number; paidAt: Date };
  warrantyDays: number;
};

/**
 * The frozen invoice details for a paid booking: inspection fee, the approved estimate's lines
 * (rate-card names in both languages; one "repair" line if they don't add up to the approved
 * amount), a late-cancel fee carried over; a cancelled booking only its late-cancel fee. Throws when the lines don't add up to the payment — an
 * invoice must never show a different total from the money received.
 */
export function buildInvoiceDetails(src: InvoiceSource): InvoiceDetails {
  const byKey = new Map(src.rateCard.map((r) => [r.key, r]));
  const lines: InvoiceLine[] = src.cancelled ? [] : [{ kind: "inspection", label: null, text: src.planReceipt ?? null, amount_paise: src.inspectionFeePaise }];
  // Nothing was delivered on a cancelled booking (06 §8): no repair lines.
  const items = src.cancelled ? [] : (src.estimateItems ?? []);
  const approved = src.cancelled ? 0 : (src.approvedEstimatePaise ?? 0);
  if (items.length > 0 && items.reduce((sum, i) => sum + i.amount_paise, 0) === approved) {
    for (const item of items) {
      const rate = item.key ? byKey.get(item.key) : undefined;
      lines.push({ kind: item.kind, label: rate ? { en: rate.en, hi: rate.hi } : null, text: rate ? null : item.name, amount_paise: item.amount_paise });
    }
  } else if (approved > 0) {
    lines.push({ kind: "repair", label: null, text: null, amount_paise: approved });
  }
  if (src.cancellationFeePaise > 0) lines.push({ kind: "late_cancel", label: null, text: null, amount_paise: src.cancellationFeePaise });
  if (!src.cancelled && src.discountPaise) lines.push({ kind: "discount", label: null, text: src.couponCode ?? null, amount_paise: src.discountPaise });

  const total = linesTotal(lines);
  if (total !== src.payment.amountPaise) throw new Error(`Invoice lines ${total} ≠ payment ${src.payment.amountPaise}`);

  return invoiceDetails.parse({
    seller: src.seller,
    bookingCode: src.bookingCode,
    service: src.service,
    completedAt: src.cancelled ? null : (src.completedAt?.toISOString() ?? null),
    lines,
    payment: { method: src.payment.method, paidTo: src.payment.paidTo, paidAt: src.payment.paidAt.toISOString() },
    warrantyDays: src.warrantyDays,
  });
}

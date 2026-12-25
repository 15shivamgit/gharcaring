import type { AddressSnapshot } from "@/lib/db/schema/bookings";
import type { Locale } from "@/lib/i18n/config";
import { fmt } from "@/lib/i18n/format";
import type { Messages } from "@/lib/i18n/messages";
import { formatDateIST, formatDateTimeIST, formatDayIST, todayIST } from "@/lib/utils/dates";
import { formatINR } from "@/lib/utils/money";
import { linesTotal, type InvoiceDetails, type InvoiceLine } from "./details";

/*
 * Every piece of text on the invoice PDF, in the reader's language (P7-T07). Pure, so the words
 * and numbers are unit-tested; lib/invoices/pdf.ts only places them on the page.
 */

export type InvoiceDocument = {
  number: string;
  issuedAt: Date;
  details: InvoiceDetails;
  customer: { name: string | null; address: AddressSnapshot };
};

export type InvoiceMessages = {
  invoice: Messages["invoice"];
  payment: Messages["bookings"]["payment"];
  estimate: Messages["estimate"];
};

export type InvoiceView = {
  lang: string;
  title: string;
  seller: { name: string; lines: string[] };
  meta: [string, string][];
  billedTo: { label: string; name: string; lines: string[] };
  booking: [string, string][];
  table: { description: string; amount: string; rows: { text: string; amount: string }[] };
  total: { label: string; amount: string };
  payment: { label: string; value: string };
  warranty: string | null;
  footer: string[];
};

const DAY_MS = 24 * 60 * 60 * 1000;

function lineText(line: InvoiceLine, locale: Locale, m: InvoiceMessages): string {
  // P9-T09: a plan visit's visit-fee line carries the plan's receipt number.
  if (line.kind === "inspection") return line.text ? fmt(m.invoice.inspectionPlan, { receipt: line.text }) : m.invoice.inspection;
  if (line.kind === "late_cancel") return m.invoice.lateCancel;
  if (line.kind === "repair") return m.payment.repair;
  if (line.kind === "discount") return line.text ? fmt(m.invoice.discountCode, { code: line.text }) : m.invoice.discount;
  // buildInvoiceDetails gives every part / labour line a rate-card label or its own text.
  const name = (line.label?.[locale] ?? line.text) as string;
  return `${name} · ${line.kind === "part" ? m.estimate.part : m.estimate.labour}`;
}

function methodText(payment: InvoiceDetails["payment"], m: InvoiceMessages): string {
  if (payment.method === "cash") return m.payment.viaCash;
  if (payment.method === "razorpay") return m.payment.viaOnline;
  return payment.paidTo === "company" ? m.payment.viaUpiCompany : m.payment.viaUpiTechnician;
}

export function addressLines(a: AddressSnapshot): string[] {
  return [a.line1, a.area, a.landmark ?? "", `${a.city} ${a.pincode}`.trim()].map((s) => s.trim()).filter(Boolean);
}

export function buildInvoiceView(doc: InvoiceDocument, locale: Locale, m: InvoiceMessages): InvoiceView {
  const t = m.invoice;
  const d = doc.details;
  const money = (paise: number) => formatINR(paise, locale);
  const total = linesTotal(d.lines);
  const done = d.completedAt ? new Date(d.completedAt) : null;
  const hasLabour = d.lines.some((l) => l.kind === "labour" || l.kind === "repair");
  const warranty =
    done && hasLabour && d.warrantyDays > 0
      ? fmt(t.warranty, { days: d.warrantyDays, date: formatDayIST(todayIST(new Date(done.getTime() + d.warrantyDays * DAY_MS)), locale) })
      : null;

  return {
    lang: locale === "hi" ? "hi-IN" : "en-IN",
    title: t.title,
    seller: {
      name: d.seller.name,
      lines: [d.seller.address, d.seller.phone ? fmt(t.phone, { phone: d.seller.phone }) : "", d.seller.gstin ? fmt(t.gstin, { gstin: d.seller.gstin }) : ""].filter(Boolean),
    },
    meta: [
      [t.number, doc.number],
      [t.date, formatDateIST(doc.issuedAt, locale)],
    ],
    billedTo: { label: t.billedTo, name: doc.customer.name?.trim() || t.customer, lines: addressLines(doc.customer.address) },
    booking: [
      [t.bookingId, d.bookingCode],
      [t.service, d.service[locale]],
      ...(done ? [[t.completedOn, formatDateIST(done, locale)] as [string, string]] : []),
    ],
    table: {
      description: t.description,
      amount: t.amount,
      rows: d.lines.map((l) => ({ text: lineText(l, locale, m), amount: l.kind === "discount" ? `−${money(l.amount_paise)}` : money(l.amount_paise) })),
    },
    total: { label: t.totalPaid, amount: money(total) },
    payment: { label: t.payment, value: fmt(t.paidAt, { method: methodText(d.payment, m), date: formatDateTimeIST(d.payment.paidAt, locale) }) },
    warranty,
    footer: [t.computerGenerated, t.thanks],
  };
}

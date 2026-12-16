import type { NextRequest } from "next/server";
import { getActiveSession } from "@/lib/auth/session";
import { getInvoiceAccess } from "@/lib/data/invoices";
import { isUuid } from "@/lib/db/ids";
import { isAppError } from "@/lib/errors";
import { readStoredFile, saveFile } from "@/lib/files/storage";
import { invoiceCachePath, invoiceFileName } from "@/lib/invoices/details";
import { renderInvoicePdf } from "@/lib/invoices/pdf";
import { buildInvoiceView } from "@/lib/invoices/view";
import { loadMessages } from "@/lib/i18n/messages";
import { ensureInvoice } from "@/lib/services/invoices";

/**
 * A booking's invoice as a PDF (P7-T07, FR-C-20, 03-data-model §6). `?lang=hi` for Hindi, else
 * English. Only the booking's customer and staff with `payment.view` in its city; everyone else —
 * and a booking that isn't paid — gets the same 404. A PDF is made once per invoice and language
 * and kept in the private upload folder; a booking paid before invoices existed gets its invoice
 * on the first download.
 */
export async function GET(request: NextRequest, ctx: RouteContext<"/api/bookings/[id]/invoice">) {
  const { id } = await ctx.params;
  const locale = request.nextUrl.searchParams.get("lang") === "hi" ? "hi" : "en";
  const session = await getActiveSession();
  // A well-formed id only: MySQL ignores trailing spaces when comparing, and the id names the
  // cache folder (P8-T05).
  if (!session || !isUuid(id)) return notFound();
  try {
    const access = await getInvoiceAccess(session.actor, id);
    const invoice = access.invoice ?? (await ensureInvoice(id));
    const cached = invoiceCachePath(id, invoice.id, locale);
    let bytes = await readStoredFile(cached);
    if (!bytes) {
      const messages = await loadMessages(locale);
      const view = buildInvoiceView(
        { number: invoice.number, issuedAt: invoice.issuedAt, details: invoice.details, customer: access.customer },
        locale,
        { invoice: messages.invoice, payment: messages.bookings.payment, estimate: messages.estimate },
      );
      bytes = await renderInvoicePdf(view, invoice.number);
      await saveFile(cached, bytes);
    }
    return new Response(new Uint8Array(bytes), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Length": String(bytes.byteLength),
        "Content-Disposition": `inline; filename="${invoiceFileName(invoice.number)}"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    if (isAppError(error) && error.code === "NOT_FOUND") return notFound();
    throw error;
  }
}

function notFound() {
  return new Response("Not found", {
    status: 404,
    headers: { "Cache-Control": "no-store", "Content-Type": "text/plain; charset=utf-8" },
  });
}

"use server";

import { adminAction } from "@/lib/auth/admin-action";
import { exportGstMonth, exportPayments } from "@/lib/export/payments";
import { parseMonth, parsePaymentFilters } from "@/lib/payments/admin-filters";
import { isAppError } from "@/lib/errors";
import type { ExportResult } from "@/lib/actions/admin-exports";

/*
 * Finance CSVs (AC-T15, 09 §6.5): the Payments tab as filtered, and one month's invoices for GST.
 * The query comes from the page's URL and is parsed again here; the export writes the audit row.
 */

const queryOf = (query: unknown) => (query && typeof query === "object" ? (query as Record<string, unknown>) : {});

async function run(label: string, make: () => Promise<Omit<Extract<ExportResult, { ok: true }>, "ok">>): Promise<ExportResult> {
  try {
    return { ok: true, ...(await make()) };
  } catch (error) {
    if (isAppError(error)) return { ok: false, code: error.code };
    console.error(`[admin-payments] ${label}`, error instanceof Error ? error.message : error);
    return { ok: false, code: "generic" };
  }
}

export const exportPaymentsAction = adminAction("payment.view", async (actor, query: unknown): Promise<ExportResult> =>
  run("export", () => exportPayments(actor, parsePaymentFilters(queryOf(query), new Date()))),
);

export const exportGstAction = adminAction("payment.view", async (actor, query: unknown): Promise<ExportResult> =>
  run("gst export", () => exportGstMonth(actor, parseMonth(queryOf(query).month, new Date()))),
);

import "server-only";
import { requireDb } from "@/lib/db/client";
import type { Actor } from "@/lib/auth/actor";
import { listPayoutsDue } from "@/lib/data/payouts";
import type { PayoutTab } from "@/lib/payouts/rules";
import { writeAudit } from "@/lib/services/audit";
import { toCsv } from "./csv";

/*
 * The payout run as a CSV (P7-T06, 09 §6.5): the list as filtered on screen, for the bank's bulk
 * transfer and checking. Phones are masked like the screen. Audit `payout.export`.
 */

const HEADERS = ["partner_id", "name", "phone", "city", "upi_id", "bank_account_name", "bank_last4", "bank_ifsc", "direction", "due_inr", "up_to"] as const;

export async function exportPayouts(actor: Actor, { until, tab, q }: { until: string; tab: PayoutTab; q?: string }) {
  const { rows } = await listPayoutsDue(actor, { until, tab, q });
  const csv = toCsv(
    HEADERS,
    rows.map((r) => [
      r.mechanicId,
      r.name,
      // 10 digits: a leading "+" would get the CSV formula guard's quote.
      r.phone.replace(/^\+91/, ""),
      r.city,
      r.upiId,
      r.bankAccountName,
      r.bankLast4,
      r.bankIfsc,
      r.duePaise > 0 ? "pay" : "collect",
      (Math.abs(r.duePaise) / 100).toFixed(2),
      until,
    ]),
  );
  await writeAudit(requireDb(), actor, { action: "payout.export", targetTable: "mechanic_ledger", payload: { until, tab, q: q ?? null, rows: rows.length } });
  return { filename: `gharcare-payouts-up-to-${until}.csv`, csv, rows: rows.length, capped: false };
}

"use server";

import { refresh } from "next/cache";
import { adminAction } from "@/lib/auth/admin-action";
import { recordPayout } from "@/lib/services/payouts";
import { exportPayouts } from "@/lib/export/payouts";
import { parsePayoutTab, parseUntil } from "@/lib/payouts/rules";
import { isAppError, type ErrorCode } from "@/lib/errors";
import type { ExportResult } from "@/lib/actions/admin-exports";

/*
 * Payouts (P7-T06, 09 §6.5): "Mark paid / received" for one partner, and the list as a CSV. The
 * service checks the permission and the partner's city again, recomputes what is due and audits.
 */

export type PayoutActionResult = { ok: true } | { ok: false; code: ErrorCode | "generic" };

const str = (value: unknown) => (typeof value === "string" ? value : undefined);

export const recordPayoutAction = adminAction("payout.manage", async (actor, input: unknown): Promise<PayoutActionResult> => {
  try {
    await recordPayout(actor, input);
  } catch (error) {
    if (isAppError(error)) return { ok: false, code: error.code };
    console.error("[admin-payouts]", error instanceof Error ? error.message : error);
    return { ok: false, code: "generic" };
  }
  refresh();
  return { ok: true };
});

export const exportPayoutsAction = adminAction("payout.manage", async (actor, query: unknown): Promise<ExportResult> => {
  const q = (query && typeof query === "object" ? query : {}) as Record<string, unknown>;
  try {
    return { ok: true, ...(await exportPayouts(actor, { until: parseUntil(q.until, new Date()), tab: parsePayoutTab(q.tab), q: str(q.q) })) };
  } catch (error) {
    if (isAppError(error)) return { ok: false, code: error.code };
    console.error("[admin-payouts] export", error instanceof Error ? error.message : error);
    return { ok: false, code: "generic" };
  }
});

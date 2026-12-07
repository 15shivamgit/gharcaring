import "server-only";
import { and, count, eq, gte, sql } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { smsMessages } from "@/lib/db/schema";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { hasPermission } from "@/lib/auth/permissions";
import { getSetting } from "./settings";

/*
 * SMS use for the admin dashboard (P6-T10, 09 §4): SMS sent per month (India time) and the
 * estimate at the `sms_price_paise` setting. MSG91's bill is exact: a long or Hindi SMS takes
 * more than one credit.
 */

export type SmsMonth = { month: string; sent: number; costPaise: number };
export const SMS_USAGE_MONTHS = 6;

const IST_OFFSET_MS = 330 * 60_000;

/** The last `months` months, this one first, each with its count (0 when none). */
export async function getSmsUsage(actor: Actor, { now = new Date(), months = SMS_USAGE_MONTHS } = {}): Promise<{ months: SmsMonth[]; pricePaise: number }> {
  if (!hasPermission(actor, "payment.view")) throw new AppError("FORBIDDEN");
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  const list: string[] = [];
  for (let i = 0; i < months; i++) list.push(new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth() - i, 1)).toISOString().slice(0, 7));
  // The first instant of the oldest month in India, in UTC.
  const from = new Date(Date.parse(`${list.at(-1)}-01T00:00:00Z`) - IST_OFFSET_MS);
  const month = sql<string>`DATE_FORMAT(DATE_ADD(${smsMessages.sentAt}, INTERVAL 330 MINUTE), '%Y-%m')`;
  const [rows, pricePaise] = await Promise.all([
    requireDb()
      .select({ month, n: count() })
      .from(smsMessages)
      .where(and(eq(smsMessages.status, "sent"), gte(smsMessages.sentAt, from)))
      .groupBy(month),
    getSetting("sms_price_paise"),
  ]);
  const byMonth = new Map(rows.map((r) => [r.month, Number(r.n)]));
  return { months: list.map((m) => ({ month: m, sent: byMonth.get(m) ?? 0, costPaise: (byMonth.get(m) ?? 0) * pricePaise })), pricePaise };
}

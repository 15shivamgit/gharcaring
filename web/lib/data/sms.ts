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
 * more than one credit. Since P9-T05 also the WhatsApp updates, at `whatsapp_price_paise`.
 */

export type SmsMonth = { month: string; sent: number; whatsapp: number; costPaise: number };
export const SMS_USAGE_MONTHS = 6;

const IST_OFFSET_MS = 330 * 60_000;

/** The last `months` months, this one first, each with its count (0 when none). */
export async function getSmsUsage(
  actor: Actor,
  { now = new Date(), months = SMS_USAGE_MONTHS } = {},
): Promise<{ months: SmsMonth[]; pricePaise: number; whatsappPricePaise: number }> {
  if (!hasPermission(actor, "payment.view")) throw new AppError("FORBIDDEN");
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  const list: string[] = [];
  for (let i = 0; i < months; i++) list.push(new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth() - i, 1)).toISOString().slice(0, 7));
  // The first instant of the oldest month in India, in UTC.
  const from = new Date(Date.parse(`${list.at(-1)}-01T00:00:00Z`) - IST_OFFSET_MS);
  const month = sql<string>`DATE_FORMAT(DATE_ADD(${smsMessages.sentAt}, INTERVAL 330 MINUTE), '%Y-%m')`;
  const [rows, pricePaise, whatsappPricePaise] = await Promise.all([
    requireDb()
      .select({ month, channel: smsMessages.channel, n: count() })
      .from(smsMessages)
      .where(and(eq(smsMessages.status, "sent"), gte(smsMessages.sentAt, from)))
      .groupBy(month, smsMessages.channel),
    getSetting("sms_price_paise"),
    getSetting("whatsapp_price_paise"),
  ]);
  const n = (m: string, channel: "sms" | "whatsapp") => Number(rows.find((r) => r.month === m && r.channel === channel)?.n ?? 0);
  return {
    months: list.map((m) => ({ month: m, sent: n(m, "sms"), whatsapp: n(m, "whatsapp"), costPaise: n(m, "sms") * pricePaise + n(m, "whatsapp") * whatsappPricePaise })),
    pricePaise,
    whatsappPricePaise,
  };
}

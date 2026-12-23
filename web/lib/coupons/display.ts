import type { Coupon } from "@/lib/db/schema/coupons";
import type { Messages } from "@/lib/i18n/messages";
import { fmt } from "@/lib/i18n/format";
import { formatINR } from "@/lib/utils/money";
import { formatDayIST } from "@/lib/utils/dates";
import type { Locale } from "@/lib/i18n/config";

/* How a coupon reads in Admin → Coupons (P9-T01): "₹100 off", "10% off, up to ₹150", the valid days. */

type Shown = Pick<Coupon, "kind" | "value" | "maxDiscountPaise" | "validFrom" | "validUntil">;

export function couponValueText(c: Shown, locale: Locale, t: Messages["admin"]["cpn"]): string {
  if (c.kind === "flat") return fmt(t.flatValue, { amount: formatINR(c.value, locale) });
  if (c.maxDiscountPaise != null) return fmt(t.percentCap, { percent: c.value, max: formatINR(c.maxDiscountPaise, locale) });
  return fmt(t.percentValue, { percent: c.value });
}

export function couponDatesText(c: Shown, locale: Locale, t: Messages["admin"]["cpn"]): string {
  const from = c.validFrom ? formatDayIST(c.validFrom, locale) : null;
  const until = c.validUntil ? formatDayIST(c.validUntil, locale) : null;
  if (from && until) return fmt(t.between, { from, until });
  if (from) return fmt(t.fromDate, { from });
  if (until) return fmt(t.untilDate, { until });
  return t.anyTime;
}

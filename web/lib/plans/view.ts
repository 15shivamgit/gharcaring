import type { Locale } from "@/lib/i18n/config";
import { formatDateIST } from "@/lib/utils/dates";

/* Small display helpers for plans (P9-T08), shared by the customer, public and staff pages. */

export const planName = (p: { nameEn: string; nameHi: string }, locale: Locale) => (locale === "hi" ? p.nameHi : p.nameEn);

/** "Ward 7, Ulao, Begusarai": the parts that are filled in. */
export const addressLine = (a: { line: string | null; area: string | null; city: string | null }) => [a.line, a.area, a.city].filter(Boolean).join(", ");

/** A plan's IST day ("YYYY-MM-DD") with its year: "24 Dec 2027". */
export const planDay = (day: string, locale: Locale) => formatDateIST(`${day}T00:00:00Z`, locale);

/** Admin → Plans numbers for one plan, or all of them (P9-T10, 06 §18.4). */
export type PlanTotals = { sold: number; active: number; revenuePaise: number; refundDue: number };
export const NO_SALES: PlanTotals = { sold: 0, active: 0, revenuePaise: 0, refundDue: 0 };

/** Every plan's numbers added up. */
export const addTotals = (all: readonly PlanTotals[]): PlanTotals =>
  all.reduce((sum, t) => ({ sold: sum.sold + t.sold, active: sum.active + t.active, revenuePaise: sum.revenuePaise + t.revenuePaise, refundDue: sum.refundDue + t.refundDue }), NO_SALES);

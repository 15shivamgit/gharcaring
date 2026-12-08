import "server-only";
import { requireDb } from "@/lib/db/client";
import type { Actor } from "@/lib/auth/actor";
import type { AdminSubscriberFilters } from "@/lib/admin/lead-filters";
import { listSubscribersForExport } from "@/lib/data/admin-leads";
import { writeAudit } from "@/lib/services/audit";
import { APP_TIME_ZONE, todayIST } from "@/lib/utils/dates";
import { EXPORT_ROW_CAP } from "./bookings";
import { toCsv } from "./csv";

/*
 * Marketing subscribers export (AC-T23, 09 §6.7b / §6.7c): the screen's filters, newest first, at
 * most 10,000 rows, and a `subscriber.export` audit row. Only roles with `subscriber.export` (owner,
 * ops manager), who see full numbers, get here.
 */

const HEADERS = ["phone", "email", "channels", "source", "consent_ist", "status", "unsubscribed_ist"] as const;

const ist = new Intl.DateTimeFormat("sv-SE", { timeZone: APP_TIME_ZONE, dateStyle: "short", timeStyle: "short" });

export async function exportSubscribers(actor: Actor, filters: AdminSubscriberFilters) {
  const fetched = await listSubscribersForExport(actor, filters, EXPORT_ROW_CAP + 1);
  const capped = fetched.length > EXPORT_ROW_CAP;
  const rows = capped ? fetched.slice(0, EXPORT_ROW_CAP) : fetched;
  const csv = toCsv(
    HEADERS,
    rows.map((r) => [
      // 10 digits: a leading "+" would get the CSV formula guard's quote.
      r.phone?.replace(/^\+91/, ""),
      r.email,
      r.channels.join(" "),
      r.source,
      ist.format(r.consentAt),
      r.unsubscribedAt ? "unsubscribed" : "subscribed",
      r.unsubscribedAt ? ist.format(r.unsubscribedAt) : null,
    ]),
  );
  await writeAudit(requireDb(), actor, {
    action: "subscriber.export",
    targetTable: "marketing_subscribers",
    payload: { filters: { ...filters, page: undefined }, rows: rows.length, capped },
  });
  return { filename: `gharcare-subscribers-${todayIST()}.csv`, csv, rows: rows.length, capped };
}

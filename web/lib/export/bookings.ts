import "server-only";
import { requireDb } from "@/lib/db/client";
import type { Actor } from "@/lib/auth/actor";
import { seesFullPhones } from "@/lib/auth/permissions";
import { maskPhone } from "@/lib/auth/phone";
import { listBookingsForExport, type AdminBookingFilters } from "@/lib/data/bookings";
import { writeAudit } from "@/lib/services/audit";
import { APP_TIME_ZONE, todayIST } from "@/lib/utils/dates";
import { planReceiptNo } from "@/lib/plans/purchase";
import { toCsv } from "./csv";

/*
 * Bookings export (AC-T02, 09 §6.7c): the table's on-screen filters and order, at most 10,000
 * rows, phone masked for the roles that see it masked, and a `booking.export` audit row.
 * Column names are fixed English identifiers so a spreadsheet's formulas keep working.
 */

export const EXPORT_ROW_CAP = 10_000;

const HEADERS = [
  "code",
  "created_ist",
  "scheduled_date",
  "time_slot",
  "status",
  "service",
  "city",
  "customer_name",
  "customer_phone",
  "technician",
  "source",
  "amount_inr",
  // P9-T09: a plan visit's receipt GCP-… (appended last, so existing formulas keep working).
  "plan_receipt",
] as const;

const createdIST = new Intl.DateTimeFormat("sv-SE", { timeZone: APP_TIME_ZONE, dateStyle: "short", timeStyle: "short" });

export type BookingsExport = { filename: string; csv: string; rows: number; capped: boolean };

export async function exportBookings(actor: Actor, filters: AdminBookingFilters): Promise<BookingsExport> {
  const fetched = await listBookingsForExport(actor, { ...filters, page: undefined, pageSize: undefined }, EXPORT_ROW_CAP + 1);
  const capped = fetched.length > EXPORT_ROW_CAP;
  const rows = capped ? fetched.slice(0, EXPORT_ROW_CAP) : fetched;
  const phoneOf = seesFullPhones(actor) ? (phone: string) => phone : maskPhone;

  const csv = toCsv(
    HEADERS,
    rows.map((r) => [
      r.code,
      createdIST.format(r.createdAt),
      r.scheduledDate,
      r.timeSlot,
      r.status,
      r.category.nameEn,
      r.city,
      r.customerName,
      phoneOf(r.customerPhone),
      r.mechanicName,
      r.source,
      (r.totalDuePaise / 100).toFixed(2),
      r.customerPlanId ? planReceiptNo(r.customerPlanId) : "",
    ]),
  );

  await writeAudit(requireDb(), actor, {
    action: "booking.export",
    targetTable: "bookings",
    payload: { filters: { ...filters, page: undefined, pageSize: undefined }, rows: rows.length, capped },
  });
  return { filename: `gharcare-bookings-${todayIST()}.csv`, csv, rows: rows.length, capped };
}

import "server-only";
import { and, eq, gte, sql } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { withTxRetry } from "@/lib/db/retry";
import { funnelDaily, reportRollups } from "@/lib/db/schema";
import { addDays } from "@/lib/bookings/slots";
import { FUNNEL_EVENTS } from "@/lib/reports/funnel";
import { REPORT_MAX_DAYS, daysOf, reportRange } from "@/lib/reports/filters";
import { todayIST } from "@/lib/utils/dates";

/*
 * The funnel summary (P8-T14, 09 §6.7, 03 §`funnel_daily`), rebuilt by the cron `report-rollup`
 * every 15 minutes: today and yesterday (IST) every run, plus up to BACKFILL_DAYS older days within
 * the 180-day window that aren't built yet, newest first. Empty days are marked built too, so a
 * run never has to look for them again. Safe to run twice: each day is deleted and rebuilt in one
 * transaction.
 */

export const FUNNEL_REPORT = "funnel";
const BACKFILL_DAYS = 30;
const LIMIT = 80;

const eventList = sql.join(
  FUNNEL_EVENTS.map((e) => sql`${e}`),
  sql`, `,
);
const prop = (key: string) => sql.raw(`JSON_UNQUOTE(JSON_EXTRACT(props, '$.${key}'))`);
/** The first non-empty value of a property among a visitor-day's events (by id), '' when none. */
const first = (column: string) => sql.raw(`LEFT(COALESCE(SUBSTRING_INDEX(GROUP_CONCAT(NULLIF(e.${column}, '') ORDER BY e.id SEPARATOR '\\n'), '\\n', 1), ''), ${LIMIT})`);

/** Rebuilds one IST day; answers how many summary rows it wrote. */
export async function rollupFunnelDay(day: string, now: Date = new Date()): Promise<number> {
  const { start, end } = reportRange(day, day);
  return withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      await tx.delete(funnelDaily).where(eq(funnelDaily.day, day));
      const step = prop("step");
      const [result] = (await tx.execute(sql`
        INSERT INTO funnel_daily (day, service, city, source, locale, viewed, step1, step2, step3, confirmed)
        SELECT ${day}, v.service, v.city, v.source, v.locale,
               COUNT(*), SUM(v.stage >= 1), SUM(v.stage >= 2), SUM(v.stage >= 3), SUM(v.stage >= 4)
        FROM (
          SELECT e.anon_id, e.service,
                 LEFT(COALESCE(MAX(NULLIF(e.city, '')), ''), ${sql.raw(String(LIMIT))}) AS city,
                 ${first("source")} AS source,
                 LEFT(${first("locale")}, 8) AS locale,
                 MAX(e.stage) AS stage
          FROM (
            SELECT id, anon_id,
                   LEFT(${prop("service")}, ${sql.raw(String(LIMIT))}) AS service,
                   ${prop("city")} AS city,
                   ${prop("source")} AS source,
                   ${prop("locale")} AS locale,
                   CASE event
                     WHEN 'service_viewed' THEN 0
                     WHEN 'booking_confirmed' THEN 4
                     ELSE CASE WHEN ${step} REGEXP '^[0-9]{1,3}$' THEN LEAST(GREATEST(CAST(${step} AS UNSIGNED), 1), 3) ELSE 1 END
                   END AS stage
            FROM analytics_events
            WHERE event IN (${eventList}) AND created_at >= ${start} AND created_at < ${end}
          ) e
          WHERE e.service IS NOT NULL AND e.service <> ''
          GROUP BY e.anon_id, e.service
        ) v
        GROUP BY v.service, v.city, v.source, v.locale
      `)) as unknown as [{ affectedRows: number }];
      await tx
        .insert(reportRollups)
        .values({ report: FUNNEL_REPORT, day, refreshedAt: now })
        .onDuplicateKeyUpdate({ set: { refreshedAt: now } });
      return Number(result.affectedRows);
    }),
  );
}

/** The cron's work: today, yesterday and the oldest days not built yet. */
export async function rollupFunnel({ now = new Date() }: { now?: Date } = {}): Promise<{ days: number; rows: number }> {
  const today = todayIST(now);
  const yesterday = addDays(today, -1);
  const oldest = addDays(today, -(REPORT_MAX_DAYS - 1));
  const built = await requireDb()
    .select({ day: reportRollups.day })
    .from(reportRollups)
    .where(and(eq(reportRollups.report, FUNNEL_REPORT), gte(reportRollups.day, oldest)));
  const done = new Set(built.map((r) => r.day));
  const missing = daysOf(oldest, addDays(yesterday, -1)).filter((d) => !done.has(d));
  const days = [...missing.reverse().slice(0, BACKFILL_DAYS), yesterday, today];
  let rows = 0;
  for (const day of days) rows += await rollupFunnelDay(day, now);
  return { days: days.length, rows };
}

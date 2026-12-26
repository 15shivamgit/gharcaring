import { bigint, datetime, index, json, mysqlTable, varchar } from "drizzle-orm/mysql-core";
import { sql } from "drizzle-orm";

/**
 * First-party analytics (ADR-018, docs/specs/03-data-model.md). Insert only via /api/events. No user
 * id: the privacy policy says these rows hold no personal data (P8-T19).
 */
export const analyticsEvents = mysqlTable(
  "analytics_events",
  {
    id: bigint("id", { mode: "number", unsigned: true }).autoincrement().primaryKey(),
    anonId: varchar("anon_id", { length: 40 }).notNull(),
    event: varchar("event", { length: 40 }).notNull(),
    props: json("props").$type<Record<string, string | number | boolean>>().notNull(),
    createdAt: datetime("created_at", { mode: "date", fsp: 3 })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(3)`),
  },
  (t) => [
    index("analytics_events_event_created_idx").on(t.event, t.createdAt),
    index("analytics_events_created_idx").on(t.createdAt),
  ],
);

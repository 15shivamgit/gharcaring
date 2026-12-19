import { datetime, index, int, mysqlEnum, mysqlTable, smallint } from "drizzle-orm/mysql-core";
import { asciiVarchar, createdAt, updatedAt, uuidColumn } from "./columns";
import { redirectSources } from "./enums";
import { profiles } from "./profiles";

/**
 * Redirect manager (AC-T21, 09 §7.11). Paths have no locale (`/services/ac-repair` covers /en and
 * /hi). Written only by lib/services/redirects.ts; read by proxy.ts from an in-memory map.
 */
export const redirects = mysqlTable(
  "redirects",
  {
    id: uuidColumn("id").primaryKey(),
    fromPath: asciiVarchar("from_path", { length: 255 }).notNull().unique(),
    toPath: asciiVarchar("to_path", { length: 255 }).notNull(),
    /** 301 permanent or 302 temporary. */
    status: smallint("status").notNull().default(301),
    source: mysqlEnum("source", redirectSources).notNull(),
    hits: int("hits").notNull().default(0),
    lastHitAt: datetime("last_hit_at", { mode: "date", fsp: 3 }),
    createdBy: uuidColumn("created_by").references(() => profiles.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("redirects_to_idx").on(t.toPath)],
);

export type Redirect = typeof redirects.$inferSelect;

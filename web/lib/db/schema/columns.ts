import { customType, datetime } from "drizzle-orm/mysql-core";
import { sql } from "drizzle-orm";

/**
 * Exact-match tokens (ids, OTPs, codes, session tokens) use ascii + binary collation,
 * so comparisons are case-sensitive and compact (03-data-model conventions).
 */
export const asciiChar = customType<{ data: string; config: { length: number } }>({
  dataType: (config) => `char(${config?.length ?? 36}) CHARACTER SET ascii COLLATE ascii_bin`,
});

export const asciiVarchar = customType<{ data: string; config: { length: number } }>({
  dataType: (config) => `varchar(${config?.length ?? 255}) CHARACTER SET ascii COLLATE ascii_bin`,
});

/** `CHAR(36)` UUID v7 primary key / foreign key column. */
export const uuidColumn = (name: string) => asciiChar(name, { length: 36 });

/** `created_at DATETIME(3)` in UTC, set by the database. */
export const createdAt = () =>
  datetime("created_at", { mode: "date", fsp: 3 })
    .notNull()
    .default(sql`CURRENT_TIMESTAMP(3)`);

/**
 * `updated_at DATETIME(3)` in UTC. Drizzle has no `onUpdateNow()` for DATETIME,
 * so the ORM sets it on every update (all writes go through Drizzle or Better Auth).
 */
export const updatedAt = () =>
  datetime("updated_at", { mode: "date", fsp: 3 })
    .notNull()
    .default(sql`CURRENT_TIMESTAMP(3)`)
    .$onUpdate(() => new Date());

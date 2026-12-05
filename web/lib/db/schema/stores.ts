import { boolean, decimal, json, mysqlTable, varchar } from "drizzle-orm/mysql-core";
import { asciiVarchar, createdAt, updatedAt, uuidColumn } from "./columns";
import type { Weekday } from "./enums";

/*
 * Stores (03-data-model `stores`, ADR-028, P3-T15): the service hub — home base of in-house
 * technicians, a walk-in point, and parts stock later. Shown on the Contact page.
 */

/** IST, 24-hour "HH:MM"; `closed` = the weekdays the store is shut. */
export type OpeningHours = { open: string; close: string; closed: Weekday[] };

export const stores = mysqlTable("stores", {
  id: uuidColumn("id").primaryKey(),
  name: varchar("name", { length: 120 }).notNull(),
  city: varchar("city", { length: 64 }).notNull(),
  address: varchar("address", { length: 300 }).notNull(),
  // Both or neither; typed in until the Phase 4 map pin.
  lat: decimal("lat", { precision: 9, scale: 6, mode: "number" }),
  lng: decimal("lng", { precision: 9, scale: 6, mode: "number" }),
  // E.164 (+91…)
  phone: asciiVarchar("phone", { length: 16 }),
  openingHours: json("opening_hours").$type<OpeningHours>().notNull(),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export type Store = typeof stores.$inferSelect;

import { boolean, decimal, int, json, mysqlEnum, mysqlTable, text, varchar } from "drizzle-orm/mysql-core";
import { asciiChar, asciiVarchar, createdAt, updatedAt, uuidColumn } from "./columns";
import { serviceKinds } from "./enums";

/*
 * Service catalog, service areas and settings (03-data-model §3, P2-T01).
 * JSON column shapes are validated with zod in lib/data (lib/validation/catalog.ts).
 */

export type LocalizedText = { en: string; hi: string };

export type RateCardItem = {
  key: string;
  en: string;
  hi: string;
  kind: "part" | "labour";
  min_paise: number;
  max_paise: number;
};

/** A scrap buying rate (P8-T18, 06 §16), per kg or per piece: `rate_paise` to the customer, `margin_paise` to GharCare. */
export type ScrapRate = {
  key: string;
  en: string;
  hi: string;
  unit: "kg" | "piece";
  rate_paise: number;
  margin_paise: number;
};

export const serviceCategories = mysqlTable("service_categories", {
  id: uuidColumn("id").primaryKey(),
  slug: asciiVarchar("slug", { length: 64 }).notNull().unique(),
  nameEn: varchar("name_en", { length: 120 }).notNull(),
  nameHi: varchar("name_hi", { length: 120 }).notNull(),
  descriptionEn: text("description_en").notNull(),
  descriptionHi: text("description_hi").notNull(),
  // lucide icon name or /icons/services/x.svg
  icon: varchar("icon", { length: 120 }).notNull(),
  inspectionFeePaise: int("inspection_fee_paise", { unsigned: true }).notNull(),
  commonIssues: json("common_issues").$type<LocalizedText[]>().notNull(),
  // Indicative prices (FR-C-23); also the estimate quick-picks (ADR-020).
  rateCard: json("rate_card").$type<RateCardItem[]>().notNull(),
  // `scrap`: a pickup that pays the customer — no visit fee, buying rates instead (P8-T18).
  kind: mysqlEnum("kind", serviceKinds).notNull().default("repair"),
  buyRates: json("buy_rates").$type<ScrapRate[]>().notNull().default([]),
  isFeatured: boolean("is_featured").notNull().default(false),
  featuredLabelEn: varchar("featured_label_en", { length: 60 }),
  featuredLabelHi: varchar("featured_label_hi", { length: 60 }),
  isActive: boolean("is_active").notNull().default(true),
  sortOrder: int("sort_order").notNull().default(0),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export type ServiceCategory = typeof serviceCategories.$inferSelect;

export const serviceAreas = mysqlTable("service_areas", {
  id: uuidColumn("id").primaryKey(),
  city: varchar("city", { length: 64 }).notNull(),
  centerLat: decimal("center_lat", { precision: 9, scale: 6, mode: "number" }).notNull(),
  centerLng: decimal("center_lng", { precision: 9, scale: 6, mode: "number" }).notNull(),
  radiusKm: decimal("radius_km", { precision: 5, scale: 2, mode: "number" }).notNull(),
  isActive: boolean("is_active").notNull().default(false),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export type ServiceArea = typeof serviceAreas.$inferSelect;

/** PIN codes we serve, for the "Do we serve my area?" check before login (P4-T05, FR-A-12). */
export const servicePincodes = mysqlTable("service_pincodes", {
  pincode: asciiChar("pincode", { length: 6 }).primaryKey(),
  city: varchar("city", { length: 64 }).notNull(),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export type ServicePincode = typeof servicePincodes.$inferSelect;

/** Key/value settings; keys, schemas and defaults live in code (lib/settings/registry.ts). */
export const appSettings = mysqlTable("app_settings", {
  key: asciiVarchar("key", { length: 100 }).primaryKey(),
  value: json("value").notNull(),
  updatedAt: updatedAt(),
});

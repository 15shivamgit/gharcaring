import { z } from "zod";

/*
 * Catalog input (03-data-model §3 service_categories). Used by the admin write functions
 * (lib/data/catalog.ts) and the seed; JSON columns are always validated before they are stored.
 */

const localized = (max: number) =>
  z.object({ en: z.string().trim().min(1).max(max), hi: z.string().trim().min(1).max(max) }).strict();

const paise = z.number().int().min(0).max(10_000_000); // ≤ ₹1,00,000

export const rateCardItem = z
  .object({
    key: z.string().regex(/^[a-z0-9_]{2,40}$/),
    en: z.string().trim().min(1).max(80),
    hi: z.string().trim().min(1).max(80),
    kind: z.enum(["part", "labour"]),
    min_paise: paise,
    max_paise: paise,
  })
  .strict()
  .refine((item) => item.max_paise >= item.min_paise, { message: "max below min", path: ["max_paise"] });

export const categoryInput = z
  .object({
    slug: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).max(64),
    nameEn: z.string().trim().min(2).max(120),
    nameHi: z.string().trim().min(2).max(120),
    descriptionEn: z.string().trim().min(1).max(2000),
    descriptionHi: z.string().trim().min(1).max(2000),
    icon: z.string().trim().min(1).max(120),
    inspectionFeePaise: paise,
    commonIssues: z.array(localized(80)).max(20),
    rateCard: z
      .array(rateCardItem)
      .max(20)
      .refine((items) => new Set(items.map((i) => i.key)).size === items.length, "duplicate rate card key"),
    isFeatured: z.boolean().default(false),
    featuredLabelEn: z.string().trim().max(60).nullish(),
    featuredLabelHi: z.string().trim().max(60).nullish(),
    isActive: z.boolean().default(true),
    sortOrder: z.number().int().min(0).max(1000).default(0),
  })
  .strict();

export type CategoryInput = z.input<typeof categoryInput>;

/** Partial update: any subset of fields (slug included — URLs change, so use with care). */
export const categoryUpdate = categoryInput.partial().strict();

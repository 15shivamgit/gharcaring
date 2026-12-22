import { z } from "zod";
import { serviceKinds } from "@/lib/db/schema/enums";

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

/** A scrap buying rate (P8-T18, 06 §16): per kg or per piece, ≤ ₹10,000 each. */
const ratePaise = z.number().int().min(0).max(1_000_000);
export const scrapRate = z
  .object({
    key: z.string().regex(/^[a-z0-9_]{2,40}$/),
    en: z.string().trim().min(1).max(80),
    hi: z.string().trim().min(1).max(80),
    unit: z.enum(["kg", "piece"]),
    rate_paise: ratePaise,
    margin_paise: ratePaise,
  })
  .strict();

const categoryFields = {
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
  kind: z.enum(serviceKinds),
  buyRates: z
    .array(scrapRate)
    .max(30)
    .refine((items) => new Set(items.map((i) => i.key)).size === items.length, "duplicate buying rate key"),
  isFeatured: z.boolean(),
  featuredLabelEn: z.string().trim().max(60).nullish(),
  featuredLabelHi: z.string().trim().max(60).nullish(),
  isActive: z.boolean(),
  sortOrder: z.number().int().min(0).max(1000),
};

export const categoryInput = z
  .object({
    ...categoryFields,
    kind: categoryFields.kind.default("repair"),
    buyRates: categoryFields.buyRates.default([]),
    isFeatured: categoryFields.isFeatured.default(false),
    isActive: categoryFields.isActive.default(true),
    sortOrder: categoryFields.sortOrder.default(0),
  })
  .strict();

export type CategoryInput = z.input<typeof categoryInput>;

/**
 * Partial update: any subset of fields (slug included — URLs change, so use with care).
 * Built from the fields without defaults, so a missing field stays untouched instead of being
 * reset to its default.
 */
export const categoryUpdate = z.object(categoryFields).partial().strict();

/* ─── Admin service form (P2-T11) ─────────────────────────────────────────────────────────────
 * The form works in rupees and plain rows; serviceFormToCategory() turns it into categoryInput.
 * Rate card keys are kept for existing rows (estimates refer to them, ADR-020) and made up from
 * the English name for new rows.
 */

const MAX_RUPEES = 100_000;
const rupees = z
  .number({ error: "invalid" })
  .min(0)
  .max(MAX_RUPEES)
  .refine((n) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6, "two decimals at most");

export const serviceFormRow = z
  .object({
    key: z.string().regex(/^[a-z0-9_]{2,40}$/).optional(),
    en: z.string().trim().min(1).max(80),
    hi: z.string().trim().min(1).max(80),
    kind: z.enum(["part", "labour"]),
    minRupees: rupees,
    maxRupees: rupees,
  })
  .strict()
  .refine((r) => r.maxRupees >= r.minRupees, { message: "max below min", path: ["maxRupees"] });

/** A buying-rate row of a scrap service (P8-T18): rupees per kg / piece, the customer's and GharCare's. */
const rateRupees = rupees.refine((n) => n <= 10_000, "too high");
export const scrapFormRow = z
  .object({
    key: z.string().regex(/^[a-z0-9_]{2,40}$/).optional(),
    en: z.string().trim().min(1).max(80),
    hi: z.string().trim().min(1).max(80),
    unit: z.enum(["kg", "piece"]),
    rateRupees,
    marginRupees: rateRupees,
  })
  .strict();

export const serviceForm = z
  .object({
    slug: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).max(64).optional(),
    nameEn: z.string().trim().min(2).max(120),
    nameHi: z.string().trim().min(2).max(120),
    descriptionEn: z.string().trim().min(1).max(2000),
    descriptionHi: z.string().trim().min(1).max(2000),
    icon: z.string().trim().min(1).max(120),
    feeRupees: rupees,
    commonIssues: z.array(localized(80)).max(20),
    rateCard: z.array(serviceFormRow).max(20),
    kind: z.enum(serviceKinds),
    buyRates: z.array(scrapFormRow).max(30),
    isFeatured: z.boolean(),
    featuredLabelEn: z.string().trim().max(60),
    featuredLabelHi: z.string().trim().max(60),
    isActive: z.boolean(),
    sortOrder: z.number().int().min(0).max(1000),
  })
  .strict()
  .refine((f) => !f.isFeatured || f.featuredLabelEn.length > 0, { message: "label needed", path: ["featuredLabelEn"] })
  .refine((f) => f.kind !== "scrap" || f.buyRates.length > 0, { message: "buying rates needed", path: ["buyRates"] });

export type ServiceForm = z.input<typeof serviceForm>;
export type ServiceFormRow = z.input<typeof serviceFormRow>;
export type ScrapFormRow = z.input<typeof scrapFormRow>;

/** "Gas refill (full)" → "gas_refill_full"; never empty, at most 36 chars before a suffix. */
export function rateKeyFrom(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 36)
    .replace(/_+$/, "");
  return base.length >= 2 ? base : "item";
}

const toPaise = (r: number) => Math.round(r * 100);

/** Keeps the given keys and makes up the missing ones from the English name, unique in the list. */
function withKeys<R extends { key?: string; en: string }>(rows: R[]): (R & { key: string })[] {
  const used = new Set(rows.flatMap((r) => (r.key ? [r.key] : [])));
  return rows.map((r) => {
    let key = r.key;
    if (!key) {
      const base = rateKeyFrom(r.en);
      key = base;
      for (let n = 2; used.has(key); n++) key = `${base}_${n}`;
      used.add(key);
    }
    return { ...r, key };
  });
}

/**
 * A parsed form → the categoryInput shape (without slug; the caller adds it on create). A scrap
 * service (06 §16) has no visit fee and no rate card; a repair service has no buying rates.
 */
export function serviceFormToCategory(form: z.output<typeof serviceForm>) {
  const scrap = form.kind === "scrap";
  const rateCard = scrap
    ? []
    : withKeys(form.rateCard).map((r) => ({ key: r.key, en: r.en, hi: r.hi, kind: r.kind, min_paise: toPaise(r.minRupees), max_paise: toPaise(r.maxRupees) }));
  const buyRates = scrap
    ? withKeys(form.buyRates).map((r) => ({ key: r.key, en: r.en, hi: r.hi, unit: r.unit, rate_paise: toPaise(r.rateRupees), margin_paise: toPaise(r.marginRupees) }))
    : [];
  return {
    nameEn: form.nameEn,
    nameHi: form.nameHi,
    descriptionEn: form.descriptionEn,
    descriptionHi: form.descriptionHi,
    icon: form.icon,
    inspectionFeePaise: scrap ? 0 : toPaise(form.feeRupees),
    commonIssues: form.commonIssues,
    rateCard,
    kind: form.kind,
    buyRates,
    isFeatured: form.isFeatured,
    featuredLabelEn: form.featuredLabelEn || null,
    featuredLabelHi: form.featuredLabelHi || null,
    isActive: form.isActive,
    sortOrder: form.sortOrder,
  };
}

/** A stored category → form values (paise → rupees). */
export function categoryToServiceForm(row: {
  slug: string;
  nameEn: string;
  nameHi: string;
  descriptionEn: string;
  descriptionHi: string;
  icon: string;
  inspectionFeePaise: number;
  commonIssues: { en: string; hi: string }[];
  rateCard: { key: string; en: string; hi: string; kind: "part" | "labour"; min_paise: number; max_paise: number }[];
  kind: "repair" | "scrap";
  buyRates: { key: string; en: string; hi: string; unit: "kg" | "piece"; rate_paise: number; margin_paise: number }[];
  isFeatured: boolean;
  featuredLabelEn: string | null;
  featuredLabelHi: string | null;
  isActive: boolean;
  sortOrder: number;
}): ServiceForm {
  return {
    slug: row.slug,
    nameEn: row.nameEn,
    nameHi: row.nameHi,
    descriptionEn: row.descriptionEn,
    descriptionHi: row.descriptionHi,
    icon: row.icon,
    feeRupees: row.inspectionFeePaise / 100,
    commonIssues: row.commonIssues.map((i) => ({ en: i.en, hi: i.hi })),
    rateCard: row.rateCard.map((r) => ({ key: r.key, en: r.en, hi: r.hi, kind: r.kind, minRupees: r.min_paise / 100, maxRupees: r.max_paise / 100 })),
    kind: row.kind,
    buyRates: row.buyRates.map((r) => ({ key: r.key, en: r.en, hi: r.hi, unit: r.unit, rateRupees: r.rate_paise / 100, marginRupees: r.margin_paise / 100 })),
    isFeatured: row.isFeatured,
    featuredLabelEn: row.featuredLabelEn ?? "",
    featuredLabelHi: row.featuredLabelHi ?? "",
    isActive: row.isActive,
    sortOrder: row.sortOrder,
  };
}

/** Empty values for "New service". Hidden until staff switch it on. */
export const EMPTY_SERVICE_FORM: ServiceForm = {
  slug: "",
  nameEn: "",
  nameHi: "",
  descriptionEn: "",
  descriptionHi: "",
  icon: "wrench",
  feeRupees: 199,
  commonIssues: [],
  rateCard: [],
  kind: "repair",
  buyRates: [],
  isFeatured: false,
  featuredLabelEn: "",
  featuredLabelHi: "",
  isActive: false,
  sortOrder: 100,
};

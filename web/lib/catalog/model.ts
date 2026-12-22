import type { LocalizedText, RateCardItem, ScrapRate, ServiceCategory } from "@/lib/db/schema";
import type { ServiceKind } from "@/lib/db/schema/enums";
import type { Locale } from "@/lib/i18n/config";
import { categoryInput, type CategoryInput } from "@/lib/validation/catalog";

/*
 * What the public pages need from a service category (FR-C-01, FR-C-23, FR-C-24).
 * Plain, serializable data so it can be cached with "use cache" (lib/catalog/cached.ts).
 */
/** A buying rate as the public sees it: GharCare's margin stays staff-only (06 §16). */
export type PublicScrapRate = Omit<ScrapRate, "margin_paise">;

export type PublicService = {
  id: string;
  slug: string;
  icon: string;
  /** `scrap`: a free pickup that pays the customer (P8-T18) — show buyRates, not the visit fee. */
  kind: ServiceKind;
  buyRates: PublicScrapRate[];
  name: LocalizedText;
  description: LocalizedText;
  inspectionFeePaise: number;
  commonIssues: LocalizedText[];
  rateCard: RateCardItem[];
  /** Set only when the service is featured on the home screen (e.g. "Winter special"). */
  featuredLabel: LocalizedText | null;
};

type CategoryRow = Pick<
  ServiceCategory,
  | "id"
  | "slug"
  | "icon"
  | "nameEn"
  | "nameHi"
  | "descriptionEn"
  | "descriptionHi"
  | "inspectionFeePaise"
  | "commonIssues"
  | "rateCard"
  | "kind"
  | "buyRates"
  | "isFeatured"
  | "featuredLabelEn"
  | "featuredLabelHi"
>;

export function toPublicService(row: CategoryRow): PublicService {
  const labelEn = row.featuredLabelEn?.trim() || null;
  const labelHi = row.featuredLabelHi?.trim() || null;
  return {
    id: row.id,
    slug: row.slug,
    icon: row.icon,
    kind: row.kind,
    buyRates: (row.buyRates ?? []).map((r) => ({ key: r.key, en: r.en, hi: r.hi, unit: r.unit, rate_paise: r.rate_paise })),
    name: { en: row.nameEn, hi: row.nameHi },
    description: { en: row.descriptionEn, hi: row.descriptionHi },
    inspectionFeePaise: row.inspectionFeePaise,
    commonIssues: row.commonIssues ?? [],
    rateCard: row.rateCard ?? [],
    featuredLabel: row.isFeatured
      ? { en: labelEn ?? labelHi ?? "", hi: labelHi ?? labelEn ?? "" }
      : null,
  };
}

/**
 * Catalog built from seed data, used only when no database is configured (the CI build job and
 * DB-less local builds). Ids are placeholders — nothing can be booked without a database anyway.
 */
export function catalogFromSeed(seed: readonly CategoryInput[]): PublicService[] {
  return seed
    .map((input) => categoryInput.parse(input))
    .filter((c) => c.isActive)
    .sort((a, b) => a.sortOrder - b.sortOrder || a.nameEn.localeCompare(b.nameEn))
    .map((c) =>
      toPublicService({
        ...c,
        id: `seed-${c.slug}`,
        featuredLabelEn: c.featuredLabelEn ?? null,
        featuredLabelHi: c.featuredLabelHi ?? null,
      }),
    );
}

export function isScrap(service: { kind: ServiceKind }): boolean {
  return service.kind === "scrap";
}

/** Services that charge a visit fee (scrap pickups are free, 06 §16): for "from ₹X" facts. */
export function feeServices<T extends { kind: ServiceKind }>(services: readonly T[]): T[] {
  return services.filter((s) => s.kind !== "scrap");
}

export function featuredServices(services: readonly PublicService[]): PublicService[] {
  return services.filter((s) => s.featuredLabel !== null);
}

/** Text in the page language, English if the Hindi copy is missing. */
export function localized(text: LocalizedText, locale: Locale): string {
  return text[locale] || text.en;
}

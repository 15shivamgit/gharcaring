import type { LocalizedText, RateCardItem, ServiceCategory } from "@/lib/db/schema";
import type { Locale } from "@/lib/i18n/config";
import { categoryInput, type CategoryInput } from "@/lib/validation/catalog";

/*
 * What the public pages need from a service category (FR-C-01, FR-C-23, FR-C-24).
 * Plain, serializable data so it can be cached with "use cache" (lib/catalog/cached.ts).
 */
export type PublicService = {
  id: string;
  slug: string;
  icon: string;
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

export function featuredServices(services: readonly PublicService[]): PublicService[] {
  return services.filter((s) => s.featuredLabel !== null);
}

/** Text in the page language, English if the Hindi copy is missing. */
export function localized(text: LocalizedText, locale: Locale): string {
  return text[locale] || text.en;
}

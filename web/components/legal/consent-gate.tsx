import { getConsentState, getPage } from "@/lib/cms/cached";
import { pageDefault } from "@/lib/cms/pages";
import { consentAudience, pagesToAccept } from "@/lib/legal/consent";
import type { Locale } from "@/lib/i18n/config";
import { getDictionary } from "@/lib/i18n/dictionaries";
import type { Profile } from "@/lib/db/schema";
import { messageChoicesOf } from "@/lib/data/message-choices";
import { ConsentSheet } from "./consent-sheet";

/**
 * Asks a customer or partner to accept again when a legal page was published with "Requires users
 * to re-accept" after the version they accepted (AC-T11), with their message choices as they are
 * now (P8-T01). Renders nothing when they are up to date.
 */
export async function ConsentGate({ profile, locale }: { profile: Pick<Profile, "id" | "role" | "consentVersion">; locale: Locale }) {
  const audience = consentAudience(profile.role);
  if (!audience) return null;
  const slugs = pagesToAccept(await getConsentState(), audience, profile.consentVersion);
  if (!slugs) return null;
  const [t, choices] = await Promise.all([getDictionary(), messageChoicesOf(profile.id, profile.role)]);
  const pages = await Promise.all(
    slugs.map(async (slug) => ({ href: `/${locale}/${slug}`, title: (await getPage(slug, locale))?.title ?? pageDefault(slug, t)?.title ?? slug })),
  );
  return <ConsentSheet pages={pages} locale={locale} partner={audience === "partner"} choices={choices} t={t.consent} tChoices={t.choices} />;
}

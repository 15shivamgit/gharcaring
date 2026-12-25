import type { Metadata } from "next";
import { seoAlternates } from "@/lib/seo/alternates";
import { Suspense } from "react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { TrackForm, TrackFormFromLink } from "@/components/track/track-form";

export async function generateMetadata(): Promise<Metadata> {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  return { title: t.track.title, description: t.track.intro, alternates: seoAlternates(locale, "/track") };
}

/**
 * Public "Track booking" (P6-T11, FR-C-27, 08 §1): booking ID + the phone number it was booked
 * with → status, day + slot, the technician's first name, an ETA band. No sign-in; linked from the
 * status SMS (`?code=`, 05 §3.1) and the footer. The page itself is static; the lookup is a
 * rate-limited Server Action.
 */
export default async function TrackPage() {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  const props = { locale, t: t.track, status: t.status, slots: t.slots };
  return (
    <div className="mx-auto w-full max-w-7xl space-y-6 px-4 py-8 md:px-6 md:py-10">
      <div className="space-y-2">
        <h1 className="text-3xl font-bold text-ink">{t.track.title}</h1>
        <p className="max-w-prose text-ink-muted">{t.track.intro}</p>
      </div>
      {/* The ID from the SMS link (?code=) is read in the browser, so the page stays static. */}
      <Suspense fallback={<TrackForm {...props} initialCode="" />}>
        <TrackFormFromLink {...props} />
      </Suspense>
    </div>
  );
}

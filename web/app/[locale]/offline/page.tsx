import type { Metadata } from "next";
import { WifiOff } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { ButtonLink } from "@/components/shared/button-link";
import { LogoMark } from "@/components/shared/logo";

export const metadata: Metadata = { robots: { index: false } };

/** Precached by the service worker and shown when a page can't load offline. */
export default async function OfflinePage() {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <main id="main" className="flex flex-1 flex-col items-center justify-center gap-4 px-6 py-16 text-center">
      <LogoMark className="size-12" />
      <span className="grid size-16 place-items-center rounded-full bg-navy-50 text-navy-700">
        <WifiOff aria-hidden="true" className="size-8" />
      </span>
      <h1 className="text-2xl font-bold">{t.offline.title}</h1>
      <p className="max-w-sm text-ink-muted">{t.offline.body}</p>
      <ButtonLink href={`/${locale}`} variant="primary">
        {t.common.retry}
      </ButtonLink>
    </main>
  );
}

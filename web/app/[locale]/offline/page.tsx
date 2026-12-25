import type { Metadata } from "next";
import { WifiOff } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { LogoMark } from "@/components/shared/logo";
import { OfflineRetry } from "@/components/offline/offline-retry";
import { OfflineBookings } from "@/components/offline/offline-bookings";

export const metadata: Metadata = { robots: { index: false } };

/**
 * Precached by the service worker and shown in place of a page that can't load offline (02 §8).
 * Below "Try again", what the customer app kept on this phone: the active bookings with their
 * start codes and the recent ones (P3-T11, P6-T08, ADR-031).
 */
export default async function OfflinePage() {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <main id="main" className="flex flex-1 flex-col items-center justify-center gap-4 px-4 py-12 text-center">
      <LogoMark className="size-12" />
      <span className="grid size-16 place-items-center rounded-full bg-navy-50 text-navy-700">
        <WifiOff aria-hidden="true" className="size-8" />
      </span>
      <h1 className="text-2xl font-bold">{t.offline.title}</h1>
      <p className="max-w-sm text-ink-muted">{t.offline.body}</p>
      <OfflineRetry label={t.common.retry} homeHref={`/${locale}`} />
      <OfflineBookings
        locale={locale}
        t={{
          offline: t.offline,
          status: t.status,
          slots: t.slots,
          codeLabel: t.book.detailCode,
          otpTitle: t.bookings.otpTitle,
          otpHelp: t.bookings.otpHelp,
          call: t.bookings.mechanicCall,
          callLabel: t.bookings.mechanicCallLabel,
        }}
      />
    </main>
  );
}

import { Suspense } from "react";
import type { Locale } from "@/lib/i18n/config";
import type { Messages } from "@/lib/i18n/messages";
import { approvedPartnerOnline } from "@/lib/mechanics/partner-routing";
import { OfferAlert } from "./offer-alert";

/**
 * The incoming offer screen for the partner app layout (P4-T08): approved partners only, starting
 * from their saved online state. Who is signed in is request data, so it streams in.
 */
export function PartnerOffers({ locale, t }: { locale: Locale; t: Messages }) {
  return (
    <Suspense fallback={null}>
      <Offers locale={locale} t={t} />
    </Suspense>
  );
}

async function Offers({ locale, t }: { locale: Locale; t: Messages }) {
  const online = await approvedPartnerOnline();
  if (online === null) return null;
  return (
    <OfferAlert
      initialOnline={online}
      locale={locale}
      t={{
        offer: t.partner.offer,
        slots: t.slots,
        today: t.partner.jobs.today,
        tomorrow: t.partner.jobs.tomorrow,
        generic: t.errors.generic,
        network: t.errors.network,
      }}
    />
  );
}

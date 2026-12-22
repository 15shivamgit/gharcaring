import { ChevronDown } from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";
import type { Locale } from "@/lib/i18n/config";
import type { PublicService } from "@/lib/catalog/model";
import { feeLabel } from "@/lib/catalog/fee";
import { isScrap } from "@/lib/catalog/model";
import { PriceRow } from "@/components/shared/price-row";
import { Card } from "@/components/ui/card";
import { LeadForm } from "@/components/leads/lead-form";
import { PincodeCheck } from "@/components/marketing/pincode-check";

/**
 * The side card of the service and city pages (P2-T04, P8-T07): inspection fee, the "booking opens
 * soon" note until the public launch, "Do we serve my area?" (P4-T05) and the call-back request
 * (AC-T23 → leads, with the service).
 * One component, so a later "Book now" changes both pages.
 */
export function ServiceSideCard({ service, locale, t }: { service: PublicService; locale: Locale; t: Messages }) {
  return (
    <Card className="h-fit space-y-4 md:sticky md:top-24">
      <PriceRow label={isScrap(service) ? t.scrap.pickupCharge : t.common.inspectionFee} amount={feeLabel(service, locale, t.scrap.freePickup)} emphasis />
      <div className="rounded-md bg-orange-50 p-4">
        <p className="font-semibold">{t.services.bookingSoonTitle}</p>
        <p className="mt-1 text-sm text-ink-muted">{t.services.bookingSoonBody}</p>
      </div>
      <section aria-labelledby="pincode-check-title" className="space-y-2">
        <h2 id="pincode-check-title" className="font-semibold">
          {t.pincode.title}
        </h2>
        <PincodeCheck bookHref={`/${locale}/app/book/${service.slug}`} locale={locale} t={t.pincode} tl={t.leads} />
      </section>
      <details className="group rounded-md border border-border" data-testid="callback">
        <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 px-4 font-semibold [&::-webkit-details-marker]:hidden">
          {t.leads.callbackTitle}
          <ChevronDown aria-hidden="true" className="size-5 transition-transform group-open:rotate-180" />
        </summary>
        <div className="space-y-3 border-t border-border p-4">
          <p className="text-sm text-ink-muted">{t.leads.callbackBody}</p>
          <LeadForm form="callback" source="service_page" service={service.slug} locale={locale} t={t.leads} />
        </div>
      </details>
    </Card>
  );
}

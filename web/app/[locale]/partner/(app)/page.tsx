import { ClipboardCheck, Hourglass, Wrench } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { requireRole } from "@/lib/auth/guards";
import { getOwnMechanic } from "@/lib/data/mechanics";
import { isEditable } from "@/lib/mechanics/application";
import { EmptyState } from "@/components/shared/empty-state";
import { ButtonLink } from "@/components/shared/button-link";

export default async function PartnerHomePage() {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  const session = await requireRole("mechanic", locale);
  const mechanic = await getOwnMechanic(session.actor);

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">{t.partner.homeTitle}</h1>
      {isEditable(mechanic.status) ? (
        // Until P3-T04 routes by status, a draft / rejected application is picked up from here.
        <section className="space-y-3 rounded-[var(--radius-lg)] border-2 border-navy-700 bg-navy-50 p-5" data-testid="registration-cta">
          <h2 className="flex items-center gap-2 text-lg font-bold">
            <ClipboardCheck aria-hidden="true" className="size-6 text-navy-700" />
            {t.partner.onb.homeCtaTitle}
          </h2>
          <p>{t.partner.onb.homeCtaBody}</p>
          <ButtonLink href={`/${locale}/partner/onboarding`} variant="cta" className="h-12">
            {t.partner.onb.homeCtaButton}
          </ButtonLink>
        </section>
      ) : mechanic.status === "pending_review" ? (
        // P3-T04 moves this to the status screen.
        <section className="space-y-2 rounded-[var(--radius-lg)] border-2 border-green-700 bg-green-50 p-5" data-testid="application-pending">
          <h2 className="flex items-center gap-2 text-lg font-bold">
            <Hourglass aria-hidden="true" className="size-6 text-green-700" />
            {t.partner.onb.pendingTitle}
          </h2>
          <p>{t.partner.onb.pendingBody}</p>
        </section>
      ) : (
        <EmptyState icon={Wrench} title={t.common.comingSoon} body={t.partner.homeBody} />
      )}
    </div>
  );
}

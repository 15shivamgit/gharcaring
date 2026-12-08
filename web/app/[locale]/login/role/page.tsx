import { Suspense } from "react";
import type { Metadata } from "next";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import type { Messages } from "@/lib/i18n/messages";
import { ensureOnboardingStep } from "@/lib/auth/onboarding";
import { RoleForm } from "@/components/auth/role-form";
import { getSetting } from "@/lib/data/settings";
import { Skeleton } from "@/components/ui/card";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: t.onboarding.roleTitle };
}

/** First login only: customer or technician (P1-T04). */
export default async function RolePage({ searchParams }: PageProps<"/[locale]/login/role">) {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <h1 className="text-2xl font-bold text-ink">{t.onboarding.roleTitle}</h1>
        <p className="text-ink-muted">{t.onboarding.roleSubtitle}</p>
      </div>
      <Suspense
        fallback={
          <div className="space-y-3">
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-24 w-full" />
          </div>
        }
      >
        <RoleStep t={t.onboarding} locale={locale} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function RoleStep({
  t,
  locale,
  searchParams,
}: {
  t: Messages["onboarding"];
  locale: string;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { next } = await ensureOnboardingStep("role", locale, searchParams);
  // Uncached, like setRole (09 §6.8): the session is read first, so the build never needs the database.
  const partnersOpen = await getSetting("partner_signups_enabled");
  return <RoleForm t={t} locale={locale} next={next} partnersOpen={partnersOpen} />;
}

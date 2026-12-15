import { Suspense } from "react";
import type { Metadata } from "next";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import type { Messages } from "@/lib/i18n/messages";
import { ensureOnboardingStep } from "@/lib/auth/onboarding";
import { ProfileForm } from "@/components/auth/profile-form";
import { Skeleton } from "@/components/ui/card";
import { consentAudience } from "@/lib/legal/consent";
import { messageChoicesOf } from "@/lib/data/message-choices";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: t.onboarding.profileTitle };
}

/** Name + consent (P1-T04). */
export default async function ProfilePage({ searchParams }: PageProps<"/[locale]/login/profile">) {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <h1 className="text-2xl font-bold text-ink">{t.onboarding.profileTitle}</h1>
        <p className="text-ink-muted">{t.onboarding.profileSubtitle}</p>
      </div>
      <Suspense
        fallback={
          <div className="space-y-4">
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-14 w-full" />
          </div>
        }
      >
        <ProfileStep t={t.onboarding} tChoices={t.choices} locale={locale} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function ProfileStep({
  t,
  tChoices,
  locale,
  searchParams,
}: {
  t: Messages["onboarding"];
  tChoices: Messages["choices"];
  locale: string;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { session, next } = await ensureOnboardingStep("profile", locale, searchParams);
  const audience = consentAudience(session.profile.role);
  // Ticked only if this number already opted in (e.g. on the contact form before signing up).
  const choices = audience ? { partner: audience === "partner", initial: await messageChoicesOf(session.profile.id, session.profile.role) } : null;
  return <ProfileForm t={t} locale={locale} next={next} defaultName={session.profile.fullName ?? ""} choices={choices} tChoices={tChoices} />;
}

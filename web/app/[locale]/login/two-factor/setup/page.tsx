import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { getSession } from "@/lib/auth/session";
import { postLoginPath, safeNextPath } from "@/lib/auth/next-url";
import type { Locale } from "@/lib/i18n/config";
import type { Messages } from "@/lib/i18n/messages";
import { MfaSetup } from "@/components/auth/mfa-setup";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { Skeleton } from "@/components/ui/card";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: t.auth.mfa.setupTitle };
}

/**
 * Staff two-step sign-in setup (P8-T04, guides/05 §4.1). Only for a signed-in admin whose session
 * hasn't passed the step: without an authenticator yet → set it up here; with one → sign in again.
 */
export default async function TwoFactorSetupPage({ searchParams }: PageProps<"/[locale]/login/two-factor/setup">) {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <Suspense
      fallback={
        <div className="space-y-4" aria-busy="true">
          <Skeleton className="h-8 w-64" />
          <Skeleton className="h-24 w-full" />
        </div>
      }
    >
      <SetupBody t={t} locale={locale} searchParams={searchParams} />
    </Suspense>
  );
}

async function SetupBody({
  t,
  locale,
  searchParams,
}: {
  t: Messages;
  locale: Locale;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [current, params] = await Promise.all([getSession(), searchParams]);
  if (!current) redirect(`/${locale}/login`);
  const next = safeNextPath(params.next);
  if (current.mfa === "passed") redirect(postLoginPath(current.profile, locale, next));

  if (current.mfa === "relogin") {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold text-ink">{t.auth.mfa.reloginTitle}</h1>
        <p className="text-ink-muted">{t.auth.mfa.reloginText}</p>
        <SignOutButton locale={locale} label={t.auth.mfa.signOut} variant="cta" size="lg" block />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold text-ink">{t.auth.mfa.setupTitle}</h1>
      <p className="text-ink-muted">{t.auth.mfa.setupIntro}</p>
      <MfaSetup t={t.auth.mfa} locale={locale} />
    </div>
  );
}

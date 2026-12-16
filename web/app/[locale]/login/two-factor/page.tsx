import { Suspense } from "react";
import type { Metadata } from "next";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { TwoFactorForm } from "@/components/auth/two-factor-form";
import { RedirectIfSignedIn } from "@/components/auth/redirect-if-signed-in";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: t.auth.mfa.title };
}

/** Step 3 for staff with two-step sign-in (P8-T04): the authenticator or a backup code. */
export default async function TwoFactorPage({ searchParams }: PageProps<"/[locale]/login/two-factor">) {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <div className="space-y-4">
      <Suspense fallback={null}>
        <RedirectIfSignedIn locale={locale} searchParams={searchParams} />
      </Suspense>
      <h1 className="text-2xl font-bold text-ink">{t.auth.mfa.title}</h1>
      <p className="text-ink-muted">{t.auth.mfa.subtitle}</p>
      <TwoFactorForm t={t.auth.mfa} locale={locale} />
    </div>
  );
}

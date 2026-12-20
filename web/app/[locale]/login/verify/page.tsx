import { Suspense } from "react";
import type { Metadata } from "next";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { VerifyForm } from "@/components/auth/verify-form";
import { RedirectIfSignedIn } from "@/components/auth/redirect-if-signed-in";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: t.auth.verifyTitle };
}

/** Step 2: the code (P1-T03, P8-T16). The number or e-mail comes from sessionStorage, never the URL. */
export default async function VerifyPage({ searchParams }: PageProps<"/[locale]/login/verify">) {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <div className="space-y-4">
      <Suspense fallback={null}>
        <RedirectIfSignedIn locale={locale} searchParams={searchParams} allowPending />
      </Suspense>
      <h1 className="font-heading text-[2rem] leading-tight font-bold tracking-tight text-ink">{t.auth.verifyTitle}</h1>
      <VerifyForm t={t.auth} locale={locale} />
    </div>
  );
}

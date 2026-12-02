import { Suspense } from "react";
import type { Metadata } from "next";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { PhoneForm } from "@/components/auth/phone-form";
import { RedirectIfSignedIn } from "@/components/auth/redirect-if-signed-in";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: t.auth.loginTitle };
}

/** Step 1: mobile number (P1-T03). `?next=` is carried through to the continue step. */
export default async function LoginPage({ searchParams }: PageProps<"/[locale]/login">) {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <div className="space-y-6">
      <Suspense fallback={null}>
        <RedirectIfSignedIn locale={locale} searchParams={searchParams} />
      </Suspense>
      <div className="space-y-2">
        <h1 className="text-2xl font-bold text-ink">{t.auth.loginTitle}</h1>
        <p className="text-ink-muted">{t.auth.loginSubtitle}</p>
      </div>
      <PhoneForm t={t.auth} locale={locale} />
    </div>
  );
}

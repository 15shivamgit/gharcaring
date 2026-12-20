import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import type { Locale } from "@/lib/i18n/config";
import { signInMethods } from "@/lib/auth/methods";
import { LoginMethods } from "@/components/auth/login-methods";
import { RedirectIfSignedIn } from "@/components/auth/redirect-if-signed-in";
import { Skeleton } from "@/components/ui/card";
import type { AuthStrings } from "@/components/auth/auth-errors";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: t.auth.loginTitle };
}

/**
 * Step 1 (P1-T03, P8-T16): "Log in or sign up" — mobile OTP (SMS / WhatsApp), e-mail code, Google.
 * `?next=` is carried through to the continue step.
 */
export default async function LoginPage({ searchParams }: PageProps<"/[locale]/login">) {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  const partnerNext = encodeURIComponent(`/${locale}/partner`);
  return (
    <div className="space-y-6 lg:space-y-5 short:space-y-3">
      <Suspense fallback={null}>
        <RedirectIfSignedIn locale={locale} searchParams={searchParams} />
      </Suspense>
      <h1 className="font-heading text-[2rem] leading-tight font-bold tracking-tight text-ink short:text-[1.75rem]">{t.auth.loginTitle}</h1>
      <Suspense fallback={<MethodsSkeleton subtitle={t.auth.loginSubtitle} />}>
        <Methods t={t.auth} locale={locale} />
      </Suspense>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-border pt-3 text-sm">
        <span className="text-ink-muted">{t.auth.partnerQuestion}</span>
        <Link href={`/${locale}/login?next=${partnerNext}`} prefetch={false} className="py-2 font-semibold text-navy-700 hover:underline">
          {t.auth.partnerLink}
        </Link>
      </div>
      <p className="text-center text-xs text-ink-muted">{t.auth.privacyNote}</p>
    </div>
  );
}

/** The methods set up on this server, read per request (no rebuild after adding a key). */
async function Methods({ t, locale }: { t: AuthStrings; locale: Locale }) {
  await connection();
  return <LoginMethods t={t} locale={locale} methods={signInMethods()} />;
}

function MethodsSkeleton({ subtitle }: { subtitle: string }) {
  return (
    <div className="space-y-4" aria-busy="true">
      <p className="text-ink-muted">{subtitle}</p>
      <Skeleton className="h-14 w-full" />
      <Skeleton className="h-14 w-full" />
    </div>
  );
}

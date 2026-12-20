import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { fmt } from "@/lib/i18n/format";
import type { Locale } from "@/lib/i18n/config";
import { getPendingIdentity, getSession } from "@/lib/auth/session";
import { safeNextPath } from "@/lib/auth/next-url";
import { signInMethods } from "@/lib/auth/methods";
import { PhoneForm } from "@/components/auth/phone-form";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { Skeleton } from "@/components/ui/card";
import type { Messages } from "@/lib/i18n/messages";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: t.auth.addPhoneTitle };
}

/**
 * After an e-mail or Google sign-in without a number (ADR-038, 08 §1.2): verify a mobile number by
 * SMS / WhatsApp; the identity is then attached to that number's account (lib/auth/sign-in-guards.ts).
 */
export default async function AddPhonePage({ searchParams }: PageProps<"/[locale]/login/phone">) {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <h1 className="font-heading text-[2rem] leading-tight font-bold tracking-tight text-ink">{t.auth.addPhoneTitle}</h1>
        <p className="text-balance text-ink-muted">{t.auth.addPhoneSubtitle}</p>
      </div>
      <Suspense
        fallback={
          <div className="space-y-4" aria-busy="true">
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
          </div>
        }
      >
        <AddPhone t={t} locale={locale} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function AddPhone({
  t,
  locale,
  searchParams,
}: {
  t: Messages;
  locale: Locale;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [current, pending, params] = await Promise.all([getSession(), getPendingIdentity(), searchParams]);
  const next = safeNextPath(params.next);
  const keepNext = next ? `?next=${encodeURIComponent(next)}` : "";
  if (current) redirect(`/${locale}/login/continue${keepNext}`);
  if (!pending) redirect(`/${locale}/login${keepNext}`);
  return (
    <div className="space-y-5">
      <p className="rounded-md border border-border bg-surface px-4 py-3 text-sm break-all text-ink" data-testid="pending-identity">
        {fmt(t.auth.signedInAs, { email: pending.email })}
      </p>
      <PhoneForm t={t.auth} locale={locale} whatsapp={signInMethods().whatsapp} help={t.auth.privacyNote} />
      <SignOutButton locale={locale} label={t.auth.useAnotherAccount} variant="ghost" size="sm" block toLogin />
    </div>
  );
}

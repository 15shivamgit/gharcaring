import { Suspense } from "react";
import type { Metadata } from "next";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { languagePickerSession } from "@/lib/mechanics/partner-routing";
import { choosePartnerLanguageAction } from "@/lib/actions/profile";
import { PartnerLogoMark } from "@/components/shared/logo";
import { Skeleton } from "@/components/ui/card";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: t.partner.language.pageTitle };
}

/** Each language in its own script, with its name in the other one underneath. */
const CHOICES = [
  { locale: "hi", label: "हिंदी", hint: "hintHi" },
  { locale: "en", label: "English", hint: "hintEn" },
] as const;

/** Mechanics who haven't chosen yet; anyone else is sent on (session read: inside <Suspense>). */
async function PickerGate({ locale, children }: { locale: string; children: React.ReactNode }) {
  await languagePickerSession(locale);
  return <>{children}</>;
}

/**
 * First-launch language picker of the partner app (FR-M-17, P3-T12, 08-screens §1.4): full
 * screen, in both languages whatever the URL says, two big buttons. Asked once — the choice is
 * saved on the profile (`locale_chosen_at`) and in the cookie; it can be changed in Profile.
 */
export default async function PartnerLanguagePage() {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  const l = t.partner.language;

  return (
    <main id="main" className="flex flex-1 flex-col items-center justify-center gap-8 px-6 py-12 text-center">
      <div className="flex flex-col items-center gap-3">
        <PartnerLogoMark className="size-16" />
        <p className="font-semibold text-navy-900">{t.common.partnerAppName}</p>
      </div>
      <h1 className="space-y-1">
        <span lang="hi" className="block text-3xl font-bold">
          {l.titleHi}
        </span>
        <span lang="en" className="block text-xl font-semibold text-ink-muted">
          {l.titleEn}
        </span>
      </h1>
      <Suspense
        fallback={
          <div className="grid w-full max-w-sm gap-4">
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-20 w-full" />
          </div>
        }
      >
        <PickerGate locale={locale}>
          <form action={choosePartnerLanguageAction} className="grid w-full max-w-sm gap-4">
            {CHOICES.map((c) => (
              <button
                key={c.locale}
                type="submit"
                name="preferredLocale"
                value={c.locale}
                lang={c.locale}
                className="flex min-h-20 flex-col items-center justify-center rounded-[var(--radius-lg)] border-2 border-navy-700 bg-surface px-4 py-3 text-navy-700 transition-colors hover:bg-navy-50 active:bg-navy-100"
                data-testid={`language-${c.locale}`}
              >
                <span className="text-2xl font-bold">{c.label}</span>
                <span className="text-sm text-ink-muted" lang={c.locale === "hi" ? "en" : "hi"}>
                  {l[c.hint]}
                </span>
              </button>
            ))}
          </form>
        </PickerGate>
      </Suspense>
      <p className="max-w-sm text-sm text-ink-muted">
        <span lang="hi">{l.laterHi}</span> · <span lang="en">{l.laterEn}</span>
      </p>
    </main>
  );
}

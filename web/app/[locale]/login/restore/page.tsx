import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { RotateCcw } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import type { Messages } from "@/lib/i18n/messages";
import type { Locale } from "@/lib/i18n/config";
import { getSession } from "@/lib/auth/session";
import { postLoginPath } from "@/lib/auth/next-url";
import { restoreAccountAction } from "@/lib/actions/account";
import { eraseOn } from "@/lib/privacy/erasure";
import { formatDateIST } from "@/lib/utils/dates";
import { fmt } from "@/lib/i18n/format";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/card";
import { SignOutButton } from "@/components/auth/sign-out-button";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: t.account.restoreTitle };
}

/** A deleted account signed in again within 30 days (P8-T02): keep it, or sign out. */
export default async function RestorePage() {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-ink">{t.account.restoreTitle}</h1>
      <Suspense fallback={<Skeleton className="h-40 w-full" />}>
        <RestoreStep t={t.account} locale={locale} />
      </Suspense>
    </div>
  );
}

async function RestoreStep({ t, locale }: { t: Messages["account"]; locale: Locale }) {
  const session = await getSession();
  if (!session) redirect(`/${locale}/login`);
  const { deletedAt } = session.profile;
  // Not deleted (or restored in another tab): on to wherever the user belongs.
  if (!deletedAt) redirect(postLoginPath(session.profile, locale, null));
  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <p className="text-lg text-ink" data-testid="restore-date">
          {fmt(t.restoreBody, { date: formatDateIST(eraseOn(deletedAt), locale) })}
        </p>
        <p className="text-ink-muted">{t.restoreHelp}</p>
      </div>
      <form action={restoreAccountAction}>
        <input type="hidden" name="locale" value={locale} />
        <Button type="submit" variant="primary" block>
          <RotateCcw aria-hidden="true" />
          {t.restoreButton}
        </Button>
      </form>
      <SignOutButton locale={locale} label={t.signOut} block />
    </div>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { CheckCircle2 } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: t.account.deletedTitle, robots: { index: false, follow: false } };
}

/** Shown after "Delete my account" (P8-T02); the user is already signed out. */
export default async function AccountDeletedPage() {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  const a = t.account;
  return (
    <div className="mx-auto w-full max-w-7xl space-y-4 px-4 py-10 text-center md:px-6">
      <CheckCircle2 aria-hidden="true" className="mx-auto size-12 text-green-700" />
      <h1 className="text-3xl font-bold text-ink">{a.deletedTitle}</h1>
      <p className="mx-auto max-w-prose text-lg text-ink">{a.deletedBody}</p>
      <p className="mx-auto max-w-prose text-ink-muted">{a.deletedRestore}</p>
      <Link
        href={`/${locale}`}
        prefetch={false}
        className="inline-flex h-12 items-center justify-center rounded-[10px] bg-navy-700 px-6 font-semibold text-on-strong hover:brightness-110"
      >
        {a.home}
      </Link>
    </div>
  );
}

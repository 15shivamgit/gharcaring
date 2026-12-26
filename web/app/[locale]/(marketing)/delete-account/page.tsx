import type { Metadata } from "next";
import Link from "next/link";
import { Hammer, Smartphone } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: t.account.webTitle, description: t.account.webIntro };
}

/**
 * Delete your account — the web link for Google Play's Data safety form (P8-T02, guides/05 §5.1,
 * guides/08). Sign in, then the app's own delete screen; nothing is deleted from this page.
 */
export default async function DeleteAccountInfoPage() {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  const a = t.account;
  const login = (next: string) => `/${locale}/login?next=${encodeURIComponent(`/${locale}${next}`)}`;
  return (
    <div className="mx-auto grid grid-cols-1 w-full max-w-7xl gap-6 px-4 py-6 md:px-6 md:py-8 lg:grid-cols-2 lg:gap-x-8">
      <header className="space-y-2 lg:col-span-2">
        <h1 className="text-3xl font-bold text-ink">{a.webTitle}</h1>
        <p className="max-w-3xl text-lg text-ink-muted">{a.webIntro}</p>
      </header>

      <section aria-labelledby="delete-steps" className="space-y-3">
        <h2 id="delete-steps" className="text-xl font-semibold">
          {a.webStepsTitle}
        </h2>
        <ol className="list-decimal space-y-1 ps-6 text-ink">
          <li>{a.webStep1}</li>
          <li>{a.webStep2}</li>
          <li>{a.webStep3}</li>
        </ol>
        <div className="flex flex-col gap-3 pt-2 sm:flex-row sm:flex-wrap">
          <Link
            href={login("/app/profile/delete")}
            prefetch={false}
            className="inline-flex h-12 items-center justify-center gap-2 rounded-[10px] bg-navy-700 px-5 font-semibold text-on-strong hover:brightness-110"
          >
            <Smartphone aria-hidden="true" className="size-5" />
            {a.webCustomer}
          </Link>
          <Link
            href={login("/partner/delete-account")}
            prefetch={false}
            className="inline-flex h-12 items-center justify-center gap-2 rounded-[10px] border-2 border-navy-700 px-5 font-semibold text-navy-700 hover:bg-navy-50"
          >
            <Hammer aria-hidden="true" className="size-5" />
            {a.webPartner}
          </Link>
        </div>
      </section>

      {/* Beside the steps on wide screens: what is erased and what is kept. */}
      <div className="space-y-6">
        <section aria-labelledby="delete-erased" className="space-y-2">
          <h2 id="delete-erased" className="text-xl font-semibold">
            {a.webErasedTitle}
          </h2>
          <p className="text-ink">{a.webErased}</p>
        </section>

        <section aria-labelledby="delete-kept" className="space-y-2">
          <h2 id="delete-kept" className="text-xl font-semibold">
            {a.webKeptTitle}
          </h2>
          <p className="text-ink">{a.webKept}</p>
        </section>
      </div>

      <p className="text-ink lg:col-span-2">
        {a.webHelp}{" "}
        <Link href={`/${locale}/contact`} prefetch={false} className="font-semibold text-navy-700 underline underline-offset-2">
          {a.webHelpLink}
        </Link>
      </p>
    </div>
  );
}

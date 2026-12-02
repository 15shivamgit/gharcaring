import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { getSession } from "@/lib/auth/session";
import { postLoginPath, safeNextPath } from "@/lib/auth/next-url";

/** Post-login router: role → profile → `next` or the role's home (lib/auth/next-url.ts). */
export default async function ContinuePage({ searchParams }: PageProps<"/[locale]/login/continue">) {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 py-16 text-center" aria-busy="true">
      <span className="size-10 animate-spin rounded-full border-4 border-navy-100 border-t-navy-700" />
      <p className="text-ink-muted">{t.auth.signingIn}</p>
      <Suspense fallback={null}>
        <RouteAfterLogin locale={locale} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function RouteAfterLogin({
  locale,
  searchParams,
}: {
  locale: string;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<null> {
  const [current, params] = await Promise.all([getSession(), searchParams]);
  if (!current) redirect(`/${locale}/login`);
  redirect(postLoginPath(current.profile, locale, safeNextPath(params.next)));
}

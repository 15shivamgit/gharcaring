import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { getPendingIdentity, getSession } from "@/lib/auth/session";
import { isCustomerIntent, postLoginPath, safeNextPath } from "@/lib/auth/next-url";
import { setRole } from "@/lib/services/profiles";

/** Post-login router: role → profile → `next` or the role's home (lib/auth/next-url.ts). */
export default async function ContinuePage({ searchParams }: PageProps<"/[locale]/login/continue">) {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 py-10 text-center" aria-busy="true">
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
  const next = safeNextPath(params.next);
  if (!current) {
    // E-mail / Google sign-in without a number yet (ADR-038): add one first.
    if (await getPendingIdentity()) redirect(`/${locale}/login/phone${next ? `?next=${encodeURIComponent(next)}` : ""}`);
    redirect(`/${locale}/login`);
  }
  // Staff whose session hasn't passed two-step sign-in set it up first (P8-T04).
  if (current.mfa !== "passed") {
    redirect(`/${locale}/login/two-factor/setup${next ? `?next=${encodeURIComponent(next)}` : ""}`);
  }

  // Came from a booking/service page: clearly a customer, skip the role question (P1-T04).
  // Only reached by the full-page navigation after OTP verify (never prefetched).
  let profile = current.profile;
  if (!profile.role && isCustomerIntent(next)) {
    try {
      profile = await setRole(current.actor, "customer");
    } catch {
      // Role was set in parallel (another tab): fall through with what we have.
    }
  }
  redirect(postLoginPath(profile, locale, next));
}

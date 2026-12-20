import { redirect } from "next/navigation";
import { getPendingIdentity, getSession } from "@/lib/auth/session";
import { safeNextPath } from "@/lib/auth/next-url";

/**
 * Already logged in? Skip the login steps (render inside <Suspense>: reads cookies). Signed in by
 * e-mail / Google without a number yet: the add-number step (ADR-038).
 */
export async function RedirectIfSignedIn({
  locale,
  searchParams,
  allowPending = false,
}: {
  locale: string;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
  /** The code step: an e-mail / Google identity verifies its new number here. */
  allowPending?: boolean;
}) {
  const [current, params] = await Promise.all([getSession(), searchParams]);
  const next = safeNextPath(params.next);
  const keepNext = next ? `?next=${encodeURIComponent(next)}` : "";
  if (current) redirect(`/${locale}/login/continue${keepNext}`);
  if (!allowPending && (await getPendingIdentity())) redirect(`/${locale}/login/phone${keepNext}`);
  return null;
}

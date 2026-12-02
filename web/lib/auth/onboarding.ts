import "server-only";
import { redirect } from "next/navigation";
import { getSession, type AppSession } from "./session";
import { postLoginPath, safeNextPath } from "./next-url";

/**
 * Keeps users on the right onboarding step: logged out → login; if this step is already done,
 * move on to wherever postLoginPath says. Returns the session and the safe `next`.
 */
export async function ensureOnboardingStep(
  step: "role" | "profile",
  locale: string,
  searchParams: Promise<Record<string, string | string[] | undefined>>,
): Promise<{ session: AppSession; next: string | null }> {
  const [session, params] = await Promise.all([getSession(), searchParams]);
  const next = safeNextPath(params.next);
  if (!session) redirect(`/${locale}/login${next ? `?next=${encodeURIComponent(next)}` : ""}`);

  const expected = postLoginPath(session.profile, locale, next);
  if (!expected.startsWith(`/${locale}/login/${step}`)) redirect(expected);
  return { session, next };
}

import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth/session";
import { safeNextPath } from "@/lib/auth/next-url";

/** Already logged in? Skip the login steps (render inside <Suspense>: reads cookies). */
export async function RedirectIfSignedIn({
  locale,
  searchParams,
}: {
  locale: string;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [current, params] = await Promise.all([getSession(), searchParams]);
  if (!current) return null;
  const next = safeNextPath(params.next);
  redirect(`/${locale}/login/continue${next ? `?next=${encodeURIComponent(next)}` : ""}`);
}

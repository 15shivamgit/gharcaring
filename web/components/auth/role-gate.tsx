import { requireRole, type AppRole } from "@/lib/auth/guards";
import { ConsentGate } from "@/components/legal/consent-gate";
import { isLocale } from "@/lib/i18n/config";

/**
 * Renders a surface's pages only for the right, fully onboarded role. Customers and partners also
 * get the re-consent sheet when a legal page changed since they accepted (AC-T11).
 * Use inside <Suspense> in the surface layout (it reads cookies — cacheComponents).
 */
export async function RoleGate({
  role,
  locale,
  children,
}: {
  role: AppRole;
  locale: string;
  children: React.ReactNode;
}) {
  const session = await requireRole(role, locale);
  return (
    <>
      {children}
      {role !== "admin" && isLocale(locale) ? <ConsentGate profile={session.profile} locale={locale} /> : null}
    </>
  );
}

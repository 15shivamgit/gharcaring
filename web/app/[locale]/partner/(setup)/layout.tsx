import { Suspense } from "react";
import { getLocale } from "@/lib/i18n/dictionaries";
import { RoleGate } from "@/components/auth/role-gate";
import { GateFallback } from "@/components/auth/gate-fallback";

/** Registration wizard and application status (P3-T02…T04): no bottom nav, one task per screen. */
export default async function PartnerSetupLayout({ children }: { children: React.ReactNode }) {
  const locale = await getLocale();
  return (
    <main id="main" className="mx-auto w-full max-w-xl flex-1 px-4 pt-4 pb-28 md:max-w-2xl">
      <Suspense fallback={<GateFallback />}>
        <RoleGate role="mechanic" locale={locale}>
          {children}
        </RoleGate>
      </Suspense>
    </main>
  );
}

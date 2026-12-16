import type { Metadata } from "next";
import Link from "next/link";
import { Menu } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { Suspense } from "react";
import { RoleGate } from "@/components/auth/role-gate";
import { GateFallback } from "@/components/auth/gate-fallback";
import { LogoMark } from "@/components/shared/logo";
import { LanguageToggle } from "@/components/shared/language-toggle";
import { ColorModeToggle } from "@/components/shared/color-mode-toggle";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { savePreferredLocaleAction } from "@/lib/actions/profile";
import { PushSyncGate } from "@/components/push/push-sync-gate";
import { AdminNav } from "@/components/admin/admin-nav";
import { AdminCommand } from "@/components/admin/admin-command";
import { AdminBottomBar } from "@/components/admin/admin-bottom-bar";

const MENU_ID = "admin-menu";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default async function AdminLayout({ children }: LayoutProps<"/[locale]/admin">) {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  const base = `/${locale}/admin`;
  // The menus this staff member may open (AC-T01); reads the session, so it streams in.
  const nav = (
    <Suspense fallback={null}>
      <AdminNav t={t} locale={locale} />
    </Suspense>
  );

  return (
    <div className="group/admin flex min-h-dvh flex-1">
      <aside className="hidden w-60 shrink-0 bg-navy-900 p-4 lg:block">
        <Link href={base} className="mb-6 flex items-center gap-2 px-2 font-bold text-white">
          <LogoMark className="size-8" />
          GharCare {t.admin.title}
        </Link>
        <nav aria-label={t.admin.menu}>{nav}</nav>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-border bg-surface px-4">
          <details id={MENU_ID} className="relative lg:hidden">
            <summary className="flex cursor-pointer list-none items-center gap-2 rounded-[10px] px-2 py-2 font-semibold text-navy-700 hover:bg-navy-50">
              <Menu aria-hidden="true" className="size-5" />
              {t.admin.menu}
            </summary>
            <nav aria-label={t.admin.menu} className="absolute top-12 left-0 max-h-[calc(100dvh-8rem)] w-64 overflow-y-auto overscroll-contain rounded-(--radius-lg) bg-navy-900 p-3 shadow-lg">
              {nav}
              {/* On phones the light / dark switch lives here: the header has no room (P8-T15). */}
              <div className="mt-3 flex items-center justify-between gap-3 border-t border-white/15 px-2 pt-3 text-sm font-medium text-white sm:hidden">
                <span aria-hidden="true">{t.common.colorMode}</span>
                <ColorModeToggle label={t.common.colorMode} />
              </div>
            </nav>
          </details>
          <span className="hidden font-semibold text-ink-muted lg:block">{t.admin.title}</span>
          <div className="flex items-center gap-2">
            {/* Search, Ctrl/⌘+K and shortcuts (AC-T02); reads the session, so it streams in. */}
            <Suspense fallback={null}>
              <AdminCommand t={t} locale={locale} />
            </Suspense>
            <ColorModeToggle label={t.common.colorMode} className="hidden sm:grid" />
            <LanguageToggle current={locale} label={t.language.label} remember persist={savePreferredLocaleAction} />
            <SignOutButton locale={locale} label={t.profile.signOut} variant="ghost" size="sm" iconOnlyOnPhone className="max-sm:px-2.5" />
          </div>
        </header>
        <main id="main" className="flex-1 p-4 pb-20 md:p-6 md:pb-20 lg:pb-6">
          {/* Pages render only for a fully onboarded admin (lib/auth/guards.ts). */}
          <Suspense fallback={<GateFallback />}>
            <RoleGate role="admin" locale={locale}>
              {children}
            </RoleGate>
          </Suspense>
        </main>
        {/* Phones and tablets: Dashboard · Bookings · Dispatch · More (AC-T03). Hidden (CSS only) on a
            page with its own bottom buttons, marked `data-own-bottom-bar` (form steps, the service form). */}
        <Suspense fallback={null}>
          <AdminBottomBar t={t} locale={locale} menuId={MENU_ID} />
        </Suspense>
        {/* Re-saves this device's alerts subscription once per visit (P6-T03). */}
        <Suspense fallback={null}>
          <PushSyncGate app="customer" />
        </Suspense>
      </div>
    </div>
  );
}

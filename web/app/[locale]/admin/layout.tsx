import type { Metadata } from "next";
import Link from "next/link";
import {
  ClipboardList,
  Globe,
  LayoutDashboard,
  Menu,
  Settings,
  Users,
  Wrench,
  Package,
  Store,
  type LucideIcon,
} from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { Suspense } from "react";
import { RoleGate } from "@/components/auth/role-gate";
import { GateFallback } from "@/components/auth/gate-fallback";
import { LogoMark } from "@/components/shared/logo";
import { LanguageToggle } from "@/components/shared/language-toggle";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { savePreferredLocaleAction } from "@/lib/actions/profile";
import { PushSyncGate } from "@/components/push/push-sync-gate";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default async function AdminLayout({ children }: LayoutProps<"/[locale]/admin">) {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  const base = `/${locale}/admin`;

  // Full IA lives in docs/specs/09-module-admin-console.md §3; items light up phase by phase.
  const items: { href: string; label: string; Icon: LucideIcon; ready: boolean }[] = [
    { href: base, label: t.admin.dashboard, Icon: LayoutDashboard, ready: true },
    { href: `${base}/bookings`, label: t.admin.bookings, Icon: ClipboardList, ready: true },
    { href: `${base}/partners`, label: t.admin.partners, Icon: Wrench, ready: true },
    { href: `${base}/customers`, label: t.admin.customers, Icon: Users, ready: false },
    { href: `${base}/services`, label: t.admin.services, Icon: Package, ready: true },
    { href: `${base}/stores`, label: t.admin.stores, Icon: Store, ready: true },
    { href: `${base}/website`, label: t.admin.website, Icon: Globe, ready: false },
    { href: `${base}/settings`, label: t.admin.settings, Icon: Settings, ready: true },
  ];

  const nav = (
    <ul className="space-y-1">
      {items.map(({ href, label, Icon, ready }) => (
        <li key={href}>
          {ready ? (
            <Link
              href={href}
              className="flex items-center gap-3 rounded-[10px] px-3 py-2.5 text-sm font-medium text-white hover:bg-white/10"
            >
              <Icon aria-hidden="true" className="size-5" />
              {label}
            </Link>
          ) : (
            <span className="flex items-center gap-3 rounded-[10px] px-3 py-2.5 text-sm text-[#9fb3c8]">
              <Icon aria-hidden="true" className="size-5" />
              {label}
              <span className="ml-auto rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-semibold tracking-wide uppercase">
                {t.common.comingSoon}
              </span>
            </span>
          )}
        </li>
      ))}
    </ul>
  );

  return (
    <div className="flex min-h-dvh flex-1">
      <aside className="hidden w-60 shrink-0 bg-navy-900 p-4 lg:block">
        <Link href={base} className="mb-6 flex items-center gap-2 px-2 font-bold text-white">
          <LogoMark className="size-8" />
          GharCare {t.admin.title}
        </Link>
        <nav aria-label={t.admin.menu}>{nav}</nav>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-border bg-surface px-4">
          <details className="relative lg:hidden">
            <summary className="flex cursor-pointer list-none items-center gap-2 rounded-[10px] px-2 py-2 font-semibold text-navy-700 hover:bg-navy-50">
              <Menu aria-hidden="true" className="size-5" />
              {t.admin.menu}
            </summary>
            <nav aria-label={t.admin.menu} className="absolute top-12 left-0 w-64 rounded-(--radius-lg) bg-navy-900 p-3 shadow-lg">
              {nav}
            </nav>
          </details>
          <span className="hidden font-semibold text-ink-muted lg:block">{t.admin.title}</span>
          <div className="flex items-center gap-2">
            <LanguageToggle current={locale} label={t.language.label} remember persist={savePreferredLocaleAction} />
            <SignOutButton locale={locale} label={t.profile.signOut} variant="ghost" size="sm" />
          </div>
        </header>
        <main id="main" className="flex-1 p-4 md:p-6">
          {/* Pages render only for a fully onboarded admin (lib/auth/guards.ts). */}
          <Suspense fallback={<GateFallback />}>
            <RoleGate role="admin" locale={locale}>
              {children}
            </RoleGate>
          </Suspense>
        </main>
        {/* Re-saves this device's alerts subscription once per visit (P6-T03). */}
        <Suspense fallback={null}>
          <PushSyncGate app="customer" />
        </Suspense>
      </div>
    </div>
  );
}

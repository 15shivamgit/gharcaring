import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ShieldOff } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { requireRole } from "@/lib/auth/guards";
import { hasPermission } from "@/lib/auth/permissions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: `${t.admin.access.noAccessTitle} · ${t.admin.title}` };
}

/**
 * An admin without an active staff row (deactivated, or never given a role) lands here from any
 * admin page (AC-T01, 09 §2). Anyone who can open the dashboard is sent there instead.
 */
export default async function AdminNoAccessPage() {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  const session = await requireRole("admin", locale);
  if (hasPermission(session.actor, "dashboard.view")) redirect(`/${locale}/admin`);
  return (
    <div className="mx-auto max-w-md space-y-3 rounded-(--radius-lg) border border-border bg-surface p-6 text-center" data-testid="no-access">
      <ShieldOff aria-hidden="true" className="mx-auto size-10 text-ink-muted" />
      <h1 className="text-xl font-bold">{t.admin.access.noAccessTitle}</h1>
      <p className="text-sm text-ink-muted">{t.admin.access.noAccessBody}</p>
    </div>
  );
}

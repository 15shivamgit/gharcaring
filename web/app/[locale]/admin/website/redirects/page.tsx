import type { Metadata } from "next";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { requirePermission } from "@/lib/auth/guards";
import { listRedirects } from "@/lib/data/admin-redirects";
import { deleteRedirectAction, importRedirectsAction, saveRedirectAction } from "@/lib/actions/admin-redirects";
import { formatDateTimeIST } from "@/lib/utils/dates";
import { WebsiteTabs } from "@/components/admin/website-tabs";
import { RedirectManager } from "@/components/admin/redirect-manager";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: `${t.admin.redirects.title} · ${t.admin.title}` };
}

/**
 * Website → Redirects (AC-T21, 09 §7.11), `cms.edit`: old addresses and where they go now. A
 * service's new web address adds its own; the proxy applies them (lib/redirects/runtime.ts).
 */
export default async function AdminRedirectsPage() {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  const { actor } = await requirePermission("cms.edit", locale); // session first: keeps the build away from the DB
  const rows = await listRedirects(actor);

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold">{t.admin.redirects.title}</h1>
        <p className="text-sm text-ink-muted">{t.admin.redirects.intro}</p>
      </div>
      <WebsiteTabs base={`/${locale}/admin/website`} current="redirects" t={t.admin.websiteTabs} />
      <RedirectManager
        rows={rows.map((r) => ({ id: r.id, from: r.from, to: r.to, status: r.status, source: r.source, hits: r.hits, lastHit: r.lastHitAt ? formatDateTimeIST(r.lastHitAt, locale) : null }))}
        actions={{ save: saveRedirectAction, remove: deleteRedirectAction, importCsv: importRedirectsAction }}
        t={t.admin.redirects}
        te={t.errors}
      />
    </div>
  );
}

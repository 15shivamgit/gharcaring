import type { Metadata } from "next";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { loadMessages } from "@/lib/i18n/messages";
import { requirePermission } from "@/lib/auth/guards";
import { hasPermission } from "@/lib/auth/permissions";
import { listMenusForAdmin } from "@/lib/data/menus";
import { MENU_KEYS, menuDefault, type MenuContent, type MenuKey } from "@/lib/cms/menus";
import { WebsiteTabs } from "@/components/admin/website-tabs";
import { MenuManager } from "@/components/admin/menu-manager";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: `${t.admin.menus.title} · ${t.admin.title}` };
}

/**
 * Website → Menus (AC-T19, 09 §7.10): the header and footer menus — items in order with the
 * header's sub-items, saved as drafts and published after the broken-link check. `cms.edit`
 * (publishing `cms.publish`).
 */
export default async function AdminMenusPage() {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  const { actor } = await requirePermission("cms.edit", locale); // session first: keeps the build away from the DB
  const [{ menus, pages, services }, en, hi] = await Promise.all([listMenusForAdmin(actor), loadMessages("en"), loadMessages("hi")]);
  const defaults = Object.fromEntries(MENU_KEYS.map((key) => [key, menuDefault(key, en, hi)])) as Record<MenuKey, MenuContent>;

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold">{t.admin.menus.title}</h1>
        <p className="text-sm text-ink-muted">{t.admin.menus.intro}</p>
      </div>
      <WebsiteTabs base={`/${locale}/admin/website`} current="menus" t={t.admin.websiteTabs} />
      <MenuManager
        menus={menus.map((m) => ({ key: m.key, content: m.content, state: m.state, updatedAt: m.updatedAt?.toISOString() ?? null }))}
        defaults={defaults}
        pages={pages}
        services={services}
        canPublish={hasPermission(actor, "cms.publish")}
        t={t.admin.menus}
        te={t.errors}
      />
    </div>
  );
}

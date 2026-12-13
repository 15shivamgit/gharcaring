import type { Metadata } from "next";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { loadMessages } from "@/lib/i18n/messages";
import { requirePermission } from "@/lib/auth/guards";
import { hasPermission } from "@/lib/auth/permissions";
import { listActiveCategories } from "@/lib/data/catalog";
import { listFaqsForAdmin } from "@/lib/data/cms-lists";
import { readTokenValues } from "@/lib/data/token-values";
import { builtinFaqs, FAQ_CATEGORIES, type FaqCategory } from "@/lib/cms/faqs";
import { CONDITIONS } from "@/lib/cms/tokens";
import { WebsiteTabs } from "@/components/admin/website-tabs";
import { FaqManager } from "@/components/admin/faq-manager";
import type { InsertItem } from "@/components/admin/markdown-field";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: `${t.admin.faqs.title} · ${t.admin.title}` };
}

/**
 * Website → FAQs (AC-T12, 09 §7.3): the questions for the FAQ page, the home page and service
 * pages; the built-in ones until someone starts editing. `cms.edit` (live changes `cms.publish`).
 */
export default async function AdminFaqsPage() {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  const { actor } = await requirePermission("cms.edit", locale); // session first: keeps the build away from the DB
  const [faqs, categories, values, en, hi] = await Promise.all([listFaqsForAdmin(actor), listActiveCategories(), readTokenValues(), loadMessages("en"), loadMessages("hi")]);
  const insert: InsertItem[] = [
    ...Object.entries(values[locale].labels).map(([name, label]) => ({ name, label, kind: "token" as const })),
    ...CONDITIONS.map((c) => ({ name: c.name, label: c[locale], kind: "condition" as const })),
  ];
  const labels = Object.fromEntries(FAQ_CATEGORIES.map((c) => [c, t.faq.sections[c].title])) as Record<FaqCategory, string>;

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold">{t.admin.faqs.title}</h1>
        <p className="text-sm text-ink-muted">{t.admin.faqs.intro}</p>
      </div>
      <WebsiteTabs base={`/${locale}/admin/website`} current="faqs" t={t.admin.websiteTabs} />
      <FaqManager
        faqs={faqs}
        builtin={faqs.length ? [] : builtinFaqs(en, hi)}
        categories={labels}
        services={categories.map((c) => ({ id: c.id, name: locale === "hi" ? c.nameHi : c.nameEn }))}
        values={values}
        insert={insert}
        canPublish={hasPermission(actor, "cms.publish")}
        t={t.admin.faqs}
        te={t.errors}
        tm={t.admin.pageEditor.markdown}
      />
    </div>
  );
}

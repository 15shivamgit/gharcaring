import type { Metadata } from "next";
import Link from "next/link";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { loadMessages } from "@/lib/i18n/messages";
import { requirePermission } from "@/lib/auth/guards";
import { pagesAttention } from "@/lib/cms/attention";
import { FIXED_PAGES, pageDefaults } from "@/lib/cms/pages";
import { fmt } from "@/lib/i18n/format";
import { formatDateTimeIST } from "@/lib/utils/dates";
import { WebsiteTabs } from "@/components/admin/website-tabs";
import { NewPageForm } from "@/components/admin/new-page-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: `${t.admin.pages.title} · ${t.admin.title}` };
}

/**
 * Website → Pages (AC-T11, 09 §7.3): the six fixed pages (Default until first saved) and the
 * custom ones, with their state and what needs attention (placeholders, token errors: AC-T24);
 * New page for a custom one. `cms.edit`.
 */
export default async function AdminPagesPage() {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  const { actor } = await requirePermission("cms.edit", locale); // session first: keeps the build away from the DB
  const [{ rows, counts }, en, hi] = await Promise.all([pagesAttention(actor), loadMessages("en"), loadMessages("hi")]);
  const p = t.admin.pages;
  const base = `/${locale}/admin/website`;
  const fixed = FIXED_PAGES.map((page) => ({ slug: page.slug, type: page.type, fixed: true, row: rows.find((r) => r.slug === page.slug) }));
  const custom = rows.filter((r) => !FIXED_PAGES.some((f) => f.slug === r.slug)).map((row) => ({ slug: row.slug, type: row.type, fixed: false, row }));
  const all = [...fixed, ...custom];

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold">{p.title}</h1>
        <p className="text-sm text-ink-muted">{p.intro}</p>
      </div>
      <WebsiteTabs base={base} current="pages" t={t.admin.websiteTabs} />
      <NewPageForm base={`${base}/pages`} t={p} te={t.errors} />
      <div className="overflow-x-auto rounded-(--radius-lg) border border-border bg-surface">
        <table className="w-full text-sm" data-testid="pages-table">
          <thead className="border-b border-border text-start text-xs text-ink-muted">
            <tr>
              <th className="px-4 py-2 text-start font-semibold">{p.colTitle}</th>
              <th className="px-4 py-2 text-start font-semibold">{p.colType}</th>
              <th className="px-4 py-2 text-start font-semibold">{p.colState}</th>
              <th className="px-4 py-2 text-start font-semibold">{p.colPublished}</th>
              <th className="px-4 py-2 text-start font-semibold">{p.colAttention}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {all.map(({ slug, type, fixed: isFixed, row }) => {
              const title = row?.titleEn || pageDefaults(slug, en, hi)?.titleEn || slug;
              const state = !row
                ? p.state.default
                : row.publishAt
                  ? fmt(p.state.scheduled, { when: formatDateTimeIST(row.publishAt, locale) })
                  : row.status === "published"
                    ? p.state.live
                    : row.status === "archived"
                      ? p.state.archived
                      : p.state.changed;
              return (
                <tr key={slug} data-testid={`page-row-${slug}`}>
                  <td className="px-4 py-3">
                    <Link href={`${base}/pages/${slug}`} className="font-semibold text-navy-700 hover:underline">
                      {title}
                    </Link>
                    <span className="block text-xs text-ink-muted">
                      /{slug}
                      {isFixed ? ` · ${p.fixed}` : ""}
                    </span>
                  </td>
                  <td className="px-4 py-3">{p.types[type]}</td>
                  <td className="px-4 py-3">{state}</td>
                  <td className="px-4 py-3 text-ink-muted">{row?.publishedAt ? formatDateTimeIST(row.publishedAt, locale) : "—"}</td>
                  <td className="px-4 py-3" data-testid={`page-attention-${slug}`}>
                    {counts[slug] ? (
                      <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-800">{fmt(p.attentionCount, { n: counts[slug] })}</span>
                    ) : (
                      <span className="text-ink-muted">—</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

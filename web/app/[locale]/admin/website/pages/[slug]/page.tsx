import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { loadMessages } from "@/lib/i18n/messages";
import { requirePermission } from "@/lib/auth/guards";
import { hasPermission } from "@/lib/auth/permissions";
import { listPageVersions, readPageForEditor } from "@/lib/data/cms";
import { canOverridePlaceholders, fixedPage, pageDefaults } from "@/lib/cms/pages";
import { CONDITIONS } from "@/lib/cms/tokens";
import { readTokenValues } from "@/lib/data/token-values";
import { isPageSlug } from "@/lib/cms/tags";
import { pageDiff } from "@/lib/cms/diff";
import { formatDateIST, formatDateTimeIST, todayIST } from "@/lib/utils/dates";
import { WebsiteTabs } from "@/components/admin/website-tabs";
import { PageEditor, type EditorDraft, type PageVersionView } from "@/components/admin/page-editor";
import type { InsertItem } from "@/components/admin/markdown-field";
import type { PageContent } from "@/lib/db/schema/cms";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: `${t.admin.pageEditor.title} · ${t.admin.title}` };
}

const full = (c: PageContent): EditorDraft => ({
  titleEn: c.titleEn,
  titleHi: c.titleHi,
  bodyEn: c.bodyEn,
  bodyHi: c.bodyHi,
  seoTitleEn: c.seoTitleEn ?? "",
  seoTitleHi: c.seoTitleHi ?? "",
  seoDescriptionEn: c.seoDescriptionEn ?? "",
  seoDescriptionHi: c.seoDescriptionHi ?? "",
});

/**
 * Website → Pages → a page (AC-T11, 09 §7.3). A fixed page never saved starts from its code
 * default; a custom page must exist. `cms.edit`; Publish and Schedule only with `cms.publish`.
 * AC-T24: today's token values (preview, problems) and the Insert token menu.
 */
export default async function AdminPageEditorPage({ params }: PageProps<"/[locale]/admin/website/pages/[slug]">) {
  const [{ slug }, t, locale] = await Promise.all([params, getDictionary(), getLocale()]);
  const { actor } = await requirePermission("cms.edit", locale);
  if (!isPageSlug(slug)) notFound();
  const [row, en, hi, values] = await Promise.all([readPageForEditor(actor, slug), loadMessages("en"), loadMessages("hi"), readTokenValues()]);
  const fixed = fixedPage(slug);
  const defaults = pageDefaults(slug, en, hi);
  if (!row && !fixed) notFound();
  const versions = row ? await listPageVersions(actor, row.id) : [];
  // Each version against the one before it (the oldest shown against the default or nothing).
  const views: PageVersionView[] = versions.map((v, i) => ({
    id: v.id,
    when: formatDateTimeIST(v.publishedAt, locale),
    note: v.note,
    by: v.by,
    reconsent: v.reconsent,
    changes: pageDiff(versions[i + 1]?.data ?? defaults, v.data),
    review: v.reviewedByName && v.reviewedOn ? { name: v.reviewedByName, on: v.reviewedOn, onText: formatDateIST(new Date(`${v.reviewedOn}T00:00:00+05:30`), locale) } : null,
  }));
  const insert: InsertItem[] = [
    ...Object.entries(values[locale].labels).map(([name, label]) => ({ name, label, kind: "token" as const })),
    ...CONDITIONS.map((c) => ({ name: c.name, label: c[locale], kind: "condition" as const })),
  ];
  const draft = full(row?.draft ?? defaults!);
  const type = row?.type ?? fixed!.type;
  const status = !row ? "default" : row.status === "published" ? "live" : "changed";
  const schedule = row?.publishAt
    ? { when: formatDateTimeIST(row.publishAt, locale), by: row.scheduledBy, note: row.scheduledNote, reconsent: row.requiresReconsent }
    : null;
  const base = `/${locale}/admin/website`;
  const e = t.admin.pageEditor;

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div className="space-y-1">
        <Link href={`${base}/pages`} className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-navy-700 hover:underline">
          <ArrowLeft aria-hidden="true" className="size-4" />
          {e.back}
        </Link>
        <h1 className="text-2xl font-bold">{draft.titleEn || slug}</h1>
        <p className="text-sm text-ink-muted">/{slug}</p>
      </div>
      <WebsiteTabs base={base} current="pages" t={t.admin.websiteTabs} />
      <PageEditor
        slug={slug}
        fixed={Boolean(fixed)}
        initialType={type}
        initial={draft}
        loaded={row ? row.updatedAt.toISOString() : null}
        status={status}
        revision={`${row?.updatedAt.toISOString() ?? "-"}:${row?.status ?? "default"}:${row?.publishAt?.toISOString() ?? "-"}:${versions.length}`}
        schedule={schedule}
        versions={views}
        canPublish={hasPermission(actor, "cms.publish")}
        previewHrefs={{ en: `/api/cms/preview?path=/en/${slug}`, hi: `/api/cms/preview?path=/hi/${slug}` }}
        values={values}
        insert={insert}
        defaults={fixed ? full(defaults!) : null}
        canOverride={canOverridePlaceholders(actor)}
        today={todayIST()}
        locale={locale}
        t={e}
        te={t.errors}
      />
    </div>
  );
}

import type { Metadata } from "next";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { loadMessages } from "@/lib/i18n/messages";
import { requirePermission } from "@/lib/auth/guards";
import { hasPermission } from "@/lib/auth/permissions";
import { listBlockVersions, listDraftBlocks, listMediaOptions } from "@/lib/data/cms";
import { HOME_PAGE, HOME_SECTIONS, homeDefaults } from "@/lib/cms/home";
import { formatDateTimeIST } from "@/lib/utils/dates";
import { HomeEditor, type EditorSection, type EditorVersion } from "@/components/admin/home-editor";
import { WebsiteTabs } from "@/components/admin/website-tabs";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: `${t.admin.homeEditor.title} · ${t.admin.title}` };
}

/**
 * Website → Home page (AC-T10, 09 §7.4): the editor starts from each section's draft, or from the
 * code defaults for a section never saved. `cms.edit`; Publish only with `cms.publish`.
 */
export default async function AdminHomeEditorPage() {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  const { actor } = await requirePermission("cms.edit", locale); // session first: keeps the build away from the DB
  const [rows, media, en, hi] = await Promise.all([listDraftBlocks(actor, HOME_PAGE), listMediaOptions(actor), loadMessages("en"), loadMessages("hi")]);
  const defaults = homeDefaults(en, hi);
  const versions = Object.fromEntries(
    await Promise.all(
      rows.map(async (row) => [row.type, (await listBlockVersions(actor, row.id)).map((v): EditorVersion => ({ id: v.id, when: formatDateTimeIST(v.publishedAt, locale), note: v.note, by: v.by }))]),
    ),
  );
  const initial: EditorSection[] = HOME_SECTIONS.map((def, index): EditorSection => {
    const row = rows.find((r) => r.type === def.type);
    return row
      ? { type: def.type, sort: row.draft.sort, visible: row.draft.visible, data: row.draft.data, loaded: row.updatedAt.toISOString(), status: row.status === "published" ? "live" : "changed" }
      : { type: def.type, sort: index, visible: def.visible, data: defaults[def.type], loaded: null, status: "default" };
  }).sort((a, b) => a.sort - b.sort);
  const h = t.admin.homeEditor;
  const base = `/${locale}/admin/website`;

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold">{h.title}</h1>
        <p className="text-sm text-ink-muted">{h.intro}</p>
      </div>
      <WebsiteTabs base={base} current="home" t={t.admin.websiteTabs} />
      <HomeEditor
        initial={initial}
        revision={initial.map((s) => `${s.type}:${s.loaded ?? "-"}:${s.status}`).join("|")}
        defaults={defaults}
        media={media}
        versions={versions}
        canPublish={hasPermission(actor, "cms.publish")}
        libraryHref={`${base}/media`}
        locale={locale}
        t={h}
        te={t.errors}
      />
    </div>
  );
}

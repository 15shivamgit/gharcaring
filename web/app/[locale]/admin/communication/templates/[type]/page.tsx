import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { loadMessages } from "@/lib/i18n/messages";
import { fmt } from "@/lib/i18n/format";
import { requirePermission } from "@/lib/auth/guards";
import { listTemplateVersions } from "@/lib/data/message-templates";
import { allowedVariables } from "@/lib/comms/templates";
import { isEditableType, isNotificationType } from "@/lib/notifications/catalog";
import { TemplateEditor } from "@/components/admin/template-editor";
import { TemplateVersions } from "@/components/admin/template-versions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: `${t.admin.comms.tabs.notifications} · ${t.admin.title}` };
}

/**
 * The notification template editor (AC-T08, 09 §6.6): starts from the version in use, or the
 * default text; the version list below.
 */
export default async function TemplateEditorPage({ params }: PageProps<"/[locale]/admin/communication/templates/[type]">) {
  const [{ type }, t, locale] = await Promise.all([params, getDictionary(), getLocale()]);
  const { actor } = await requirePermission("comms.templates", locale);
  if (!isNotificationType(type) || !isEditableType(type)) notFound();
  const [versions, en, hi] = await Promise.all([listTemplateVersions(actor, type), loadMessages("en"), loadMessages("hi")]);
  const active = versions.find((v) => v.isActive);
  const initial = active
    ? { titleEn: active.titleEn, titleHi: active.titleHi, bodyEn: active.bodyEn, bodyHi: active.bodyHi }
    : { titleEn: en.notifications[type].title, titleHi: hi.notifications[type].title, bodyEn: en.notifications[type].body, bodyHi: hi.notifications[type].body };
  const c = t.admin.comms;
  const name = c.types[type as keyof typeof c.types];

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <Link href={`/${locale}/admin/communication`} className="inline-flex items-center gap-1 text-sm font-semibold text-navy-700 hover:underline">
        <ArrowLeft aria-hidden="true" className="size-4" />
        {c.back}
      </Link>
      <h1 className="text-2xl font-bold">{fmt(c.editorTitle, { name })}</h1>
      <TemplateEditor
        type={type}
        initial={initial}
        allowed={allowedVariables(type, en.notifications, hi.notifications)}
        previewMessages={{ en: { notifications: en.notifications, slots: en.slots }, hi: { notifications: hi.notifications, slots: hi.slots } }}
        t={c}
        te={t.errors}
      />
      <TemplateVersions type={type} versions={versions} locale={locale} t={c} te={t.errors} />
    </div>
  );
}

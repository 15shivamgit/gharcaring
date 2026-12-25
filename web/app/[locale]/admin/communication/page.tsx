import type { Metadata } from "next";
import Link from "next/link";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { fmt } from "@/lib/i18n/format";
import { requirePermission } from "@/lib/auth/guards";
import { listActiveTemplates } from "@/lib/data/message-templates";
import { NOTIFICATION_TYPES, isEditableType, noticeAudience } from "@/lib/notifications/catalog";
import { CommsTabs } from "@/components/admin/comms-tabs";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: `${t.admin.comms.title} · ${t.admin.title}` };
}

const GROUPS = ["customer", "mechanic", "admin"] as const;

/**
 * Communication → Notifications (AC-T08, 09 §6.6): every editable notification type by audience,
 * with its title now and whether it is the default text or an edited version.
 */
export default async function AdminCommunicationPage() {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  const { actor } = await requirePermission("comms.templates", locale); // session first: keeps the build away from the DB
  const active = await listActiveTemplates(actor);
  const c = t.admin.comms;
  const base = `/${locale}/admin/communication`;
  const types = NOTIFICATION_TYPES.filter(isEditableType);

  return (
    <div className="space-y-5">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold">{c.title}</h1>
        <p className="text-sm text-ink-muted">{c.intro}</p>
      </div>
      <CommsTabs actor={actor} base={base} current="notifications" t={c} />
      {/* Wide screens: the audience lists in two balanced columns, read top to bottom. */}
      <div className="space-y-5 xl:columns-2 xl:gap-6">
        {GROUPS.map((group) => (
          <section key={group} aria-labelledby={`group-${group}`} className="space-y-2 break-inside-avoid">
            <h2 id={`group-${group}`} className="font-semibold">
              {c.audiences[group]}
            </h2>
            <ul className="divide-y divide-border rounded-(--radius-lg) border border-border bg-surface">
              {types
                .filter((type) => noticeAudience(type) === group)
                .map((type) => {
                  const edit = active.get(type);
                  return (
                    <li key={type} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3" data-type={type}>
                      <div className="min-w-0 space-y-0.5">
                        <p className="text-sm font-semibold">{c.types[type as keyof typeof c.types]}</p>
                        <p className="truncate text-sm text-ink-muted">{edit ? edit.titleEn : t.notifications[type].title}</p>
                      </div>
                      <div className="flex items-center gap-3">
                        <span
                          className={
                            edit
                              ? "rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800"
                              : "rounded-full border border-border px-2 py-0.5 text-xs font-semibold text-ink-muted"
                          }
                        >
                          {edit ? fmt(c.edited, { version: edit.version }) : c.default}
                        </span>
                        <Link href={`${base}/templates/${type}`} className="inline-flex min-h-11 items-center text-sm font-semibold text-navy-700 hover:underline">
                          {c.edit}
                          <span className="sr-only">: {c.types[type as keyof typeof c.types]}</span>
                        </Link>
                      </div>
                    </li>
                  );
                })}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}

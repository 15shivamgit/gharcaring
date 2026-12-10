import type { Metadata } from "next";
import Link from "next/link";
import { Plus } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { fmt } from "@/lib/i18n/format";
import { requirePermission } from "@/lib/auth/guards";
import { listBroadcasts } from "@/lib/data/broadcasts";
import type { BroadcastStatus } from "@/lib/db/schema/enums";
import { formatDateTimeIST } from "@/lib/utils/dates";
import { CommsTabs } from "@/components/admin/comms-tabs";
import { BroadcastCancel } from "@/components/admin/broadcast-cancel";
import { buttonVariants } from "@/components/ui/button";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: `${t.admin.comms.tabs.broadcasts} · ${t.admin.title}` };
}

const TONE: Record<BroadcastStatus, string> = {
  scheduled: "bg-blue-50 text-blue-600",
  sent: "bg-green-50 text-green-700",
  cancelled: "border border-border bg-surface text-ink-muted",
};

/** Communication → Broadcasts (AC-T08, 09 §6.6): scheduled and sent broadcasts, newest time first. */
export default async function AdminBroadcastsPage() {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  const { actor } = await requirePermission("comms.broadcast", locale);
  const rows = await listBroadcasts(actor);
  const c = t.admin.comms;
  const base = `/${locale}/admin/communication`;
  const hi = locale === "hi";

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-2xl font-bold">{c.title}</h1>
        <Link href={`${base}/broadcasts/new`} className={buttonVariants({ size: "sm" })}>
          <Plus aria-hidden="true" />
          {c.newBroadcast}
        </Link>
      </div>
      <CommsTabs actor={actor} base={base} current="broadcasts" t={c} />
      <p className="text-sm text-ink-muted">{c.limitHint}</p>
      {rows.length === 0 ? (
        <p className="rounded-(--radius-lg) border border-border bg-surface p-6 text-center text-sm text-ink-muted">{c.noBroadcasts}</p>
      ) : (
        <ul className="divide-y divide-border rounded-(--radius-lg) border border-border bg-surface" data-testid="broadcast-list">
          {rows.map((b) => {
            const title = hi ? b.titleHi : b.titleEn;
            const audience = [
              b.audience.to === "customers" ? c.toCustomers : c.toPartners,
              b.audience.cities.length ? b.audience.cities.join(", ") : c.allCities,
              ...(b.audience.skills.length ? [fmt(c.skillsCount, { count: b.audience.skills.length })] : []),
            ].join(" · ");
            return (
              <li key={b.id} className="flex flex-wrap items-start justify-between gap-3 px-4 py-3" data-broadcast={b.id} data-status={b.status}>
                <div className="min-w-0 space-y-0.5">
                  <p className="text-sm font-semibold">{title}</p>
                  <p className="line-clamp-2 text-sm text-ink-muted">{hi ? b.bodyHi : b.bodyEn}</p>
                  <p className="text-xs text-ink-muted">
                    {audience} · {formatDateTimeIST(b.sentAt ?? b.scheduledAt, locale)}
                    {b.by ? ` · ${b.by}` : ""}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {b.status === "sent" && b.recipientsCount !== null ? (
                    <span className="text-xs text-ink-muted tabular-nums" data-testid="reached">
                      {c.colReached}: {b.recipientsCount}
                    </span>
                  ) : null}
                  <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${TONE[b.status]}`}>{c.status[b.status]}</span>
                  {b.status === "scheduled" ? <BroadcastCancel id={b.id} title={title} t={c} te={t.errors} /> : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

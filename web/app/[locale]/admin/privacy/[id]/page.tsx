import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { requirePermission } from "@/lib/auth/guards";
import { getPrivacyRequest } from "@/lib/data/admin-privacy";
import { completePrivacyRequestAction, deleteForPrivacyRequestAction, rejectPrivacyRequestAction } from "@/lib/actions/admin-system";
import { exportUserDataAction } from "@/lib/actions/admin-exports";
import { isAppError } from "@/lib/errors";
import { eraseOn } from "@/lib/privacy/erasure";
import { formatDateIST, formatDateTimeIST } from "@/lib/utils/dates";
import { fmt } from "@/lib/i18n/format";
import { notFound } from "next/navigation";
import { PrivacySlaChip } from "@/components/admin/privacy-sla-chip";
import { PrivacyRequestActions } from "@/components/admin/privacy-request-actions";
import { UserDataExport } from "@/components/admin/user-data-export";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: `${t.admin.pr.detailTitle} · ${t.admin.title}` };
}

/**
 * One privacy request (AC-T16, 09 §6.8): who, what, by when, and — while open — the steps and
 * actions for its type; once closed, the completion record.
 */
export default async function AdminPrivacyRequestPage({ params }: PageProps<"/[locale]/admin/privacy/[id]">) {
  const [{ id }, t, locale] = await Promise.all([params, getDictionary(), getLocale()]);
  const session = await requirePermission("privacy.requests", locale);
  const row = await getPrivacyRequest(session.actor, id).catch((error: unknown) => {
    if (isAppError(error) && error.code === "NOT_FOUND") notFound();
    throw error;
  });
  const p = t.admin.pr;
  const base = `/${locale}/admin`;
  const personHref = row.personRole === "mechanic" ? `${base}/partners/${row.userId}` : `${base}/customers/${row.userId}`;
  const now = new Date();
  const step = { export: p.exportStep, delete: p.deleteStep, correct: p.correctStep }[row.type];

  return (
    <div className="space-y-5">
      <Link href={`${base}/privacy`} className="inline-flex items-center gap-1 text-sm font-semibold text-navy-700 hover:underline">
        <ArrowLeft aria-hidden="true" className="size-4" />
        {p.back}
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{p.types[row.type]}</h1>
          <p className="text-sm text-ink-muted">{p.detailTitle}</p>
        </div>
        <span className="flex items-center gap-2">
          <span className="text-sm font-semibold" data-testid="privacy-status">
            {p.statuses[row.status]}
          </span>
          <PrivacySlaChip dueAt={row.dueAt} status={row.status} now={now} locale={locale} t={p} />
        </span>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2 lg:items-start">
        <dl className="grid grid-cols-1 gap-3 rounded-(--radius-lg) border border-border bg-surface p-4 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-ink-muted">{p.person}</dt>
            <dd>
              <Link href={personHref} className="font-semibold text-navy-700 hover:underline">
                {row.personName || "—"}
              </Link>{" "}
              <span className="text-ink-muted">· {row.personRole === "mechanic" ? p.rolePartner : p.roleCustomer}</span>
            </dd>
          </div>
          <div>
            <dt className="text-ink-muted">{p.received}</dt>
            <dd>
              {formatDateTimeIST(row.createdAt, locale)} · {p.channels[row.channel]}
            </dd>
          </div>
          <div>
            <dt className="text-ink-muted">{p.loggedBy}</dt>
            <dd>{row.createdByName || "—"}</dd>
          </div>
          <div>
            <dt className="text-ink-muted">{p.due}</dt>
            <dd>{formatDateIST(row.dueAt, locale)}</dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-ink-muted">{p.details}</dt>
            <dd className="whitespace-pre-wrap">{row.details || <span className="text-ink-muted">{p.noDetails}</span>}</dd>
          </div>
        </dl>

        {row.status === "open" ? (
          <section className="space-y-4 rounded-(--radius-lg) border border-border bg-surface p-4">
            <p className="text-sm">{step}</p>
            {row.type === "export" ? <UserDataExport userId={row.userId} action={exportUserDataAction} t={t.admin.privacy} /> : null}
            <PrivacyRequestActions
              id={row.id}
              type={row.type}
              completeAction={completePrivacyRequestAction}
              deleteAction={deleteForPrivacyRequestAction}
              rejectAction={rejectPrivacyRequestAction}
              t={p}
              te={t.errors}
            />
          </section>
        ) : (
          <section className="space-y-2 rounded-(--radius-lg) border border-border bg-surface p-4 text-sm" data-testid="privacy-record">
            <p className="font-semibold">
              {fmt(row.status === "done" ? p.doneBy : p.rejectedBy, { name: row.handledByName || "—", date: row.completedAt ? formatDateTimeIST(row.completedAt, locale) : "—" })}
            </p>
            {row.type === "delete" && row.status === "done" && row.personDeletedAt ? (
              <p data-testid="privacy-erase">
                {row.personAnonymisedAt
                  ? fmt(p.accountErased, { date: formatDateIST(row.personAnonymisedAt, locale) })
                  : fmt(p.accountDeleted, { date: formatDateIST(eraseOn(row.personDeletedAt), locale) })}
              </p>
            ) : null}
            {row.resolution ? (
              <p className="whitespace-pre-wrap">
                <span className="text-ink-muted">{p.resolution}: </span>
                {row.resolution}
              </p>
            ) : null}
          </section>
        )}
      </div>
    </div>
  );
}

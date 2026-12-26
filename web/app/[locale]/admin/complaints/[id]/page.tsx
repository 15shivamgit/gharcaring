import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { fmt } from "@/lib/i18n/format";
import { requirePermission } from "@/lib/auth/guards";
import { getComplaintForAdmin } from "@/lib/data/complaints";
import { complaintNoteAction, moveComplaintAction } from "@/lib/actions/admin-complaints";
import { isAppError } from "@/lib/errors";
import { formatDateTimeIST } from "@/lib/utils/dates";
import { ComplaintStatusChip } from "@/components/admin/complaint-status-chip";
import { ComplaintActions } from "@/components/admin/complaint-actions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: `${t.admin.cp.details} · ${t.admin.title}` };
}

const card = "space-y-3 rounded-(--radius-lg) border border-border bg-surface p-4";
const link = "font-semibold text-navy-700 hover:underline";

/**
 * One complaint for staff (P8-T03, 06 §15): what the customer wrote and their photos, the booking,
 * customer and technician, the actions and the whole timeline. Outside the staff member's cities → 404.
 */
export default async function AdminComplaintPage({ params }: PageProps<"/[locale]/admin/complaints/[id]">) {
  const [{ id }, t, locale] = await Promise.all([params, getDictionary(), getLocale()]);
  const session = await requirePermission("complaint.manage", locale);

  let complaint;
  try {
    complaint = await getComplaintForAdmin(session.actor, id);
  } catch (error) {
    if (isAppError(error) && error.code === "NOT_FOUND") notFound();
    throw error;
  }

  const c = t.admin.cp;
  const admin = `/${locale}/admin`;
  const service = locale === "hi" ? complaint.service.nameHi : complaint.service.nameEn;
  const details: [string, React.ReactNode][] = [
    [c.raised, formatDateTimeIST(complaint.createdAt, locale)],
    [c.category, c.categories[complaint.category]],
    [
      c.booking,
      <Link key="b" href={`${admin}/bookings/${complaint.bookingId}`} className={link}>
        {complaint.bookingCode} · {service}
      </Link>,
    ],
    [
      c.customer,
      <Link key="c" href={`${admin}/customers/${complaint.raisedBy}`} className={link}>
        {complaint.customerName ?? c.someone}
      </Link>,
    ],
    [
      c.technician,
      complaint.mechanicId ? (
        <Link key="m" href={`${admin}/partners/${complaint.mechanicId}`} className={link}>
          {complaint.technicianName ?? c.someone}
        </Link>
      ) : (
        "—"
      ),
    ],
    [c.colCity, complaint.city ?? "—"],
    [c.assignee, complaint.assigneeName ?? <span className="text-ink-muted">{c.unassigned}</span>],
  ];

  return (
    <div className="space-y-5">
      <Link href={`${admin}/complaints`} className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-navy-700 hover:underline">
        <ArrowLeft aria-hidden="true" className="size-4" />
        {c.back}
      </Link>

      <h1 className="flex flex-wrap items-center gap-2 text-2xl font-bold">
        {c.details} · {complaint.bookingCode}
        <span data-testid="complaint-admin-status">
          <ComplaintStatusChip status={complaint.status} label={c.statuses[complaint.status]} />
        </span>
      </h1>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1fr_22rem]">
        <div className="space-y-5">
          <section aria-labelledby="complaint-details-title" className={card}>
            <h2 id="complaint-details-title" className="sr-only">
              {c.details}
            </h2>
            <dl className="grid grid-cols-[7rem_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm sm:grid-cols-[10rem_minmax(0,1fr)]" data-testid="complaint-details">
              {details.map(([label, value]) => (
                <div key={label} className="contents">
                  <dt className="text-ink-muted">{label}</dt>
                  <dd className="font-medium wrap-break-word">{value}</dd>
                </div>
              ))}
            </dl>
          </section>

          <section aria-labelledby="complaint-text-title" className={card}>
            <h2 id="complaint-text-title" className="font-semibold">
              {c.description}
            </h2>
            <p className="text-sm whitespace-pre-line" data-testid="complaint-description">
              {complaint.description || <span className="text-ink-muted">{c.erased}</span>}
            </p>
            {complaint.photoFileIds.length ? (
              <ul className="grid grid-cols-3 gap-2 sm:max-w-md" aria-label={c.photos} data-testid="complaint-photos">
                {complaint.photoFileIds.map((fileId, i) => (
                  <li key={fileId} className="aspect-square overflow-hidden rounded-md border border-border bg-navy-50">
                    <a href={`/api/files/${fileId}`} target="_blank" rel="noreferrer" className="block size-full">
                      {/* Private file served by /api/files with the complaint.manage check; next/image can't fetch it with the session. */}
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={`/api/files/${fileId}`} alt={fmt(c.photoAlt, { n: i + 1 })} className="size-full object-cover" loading="lazy" />
                    </a>
                  </li>
                ))}
              </ul>
            ) : null}
          </section>

          {complaint.status === "resolved" && complaint.resolutionNote ? (
            <section aria-labelledby="complaint-resolution-title" className="space-y-2 rounded-(--radius-lg) bg-green-50 p-4" data-testid="complaint-admin-resolution">
              <h2 id="complaint-resolution-title" className="font-semibold text-green-700">
                {c.resolution}
              </h2>
              <p className="text-sm whitespace-pre-line">{complaint.resolutionNote}</p>
              {complaint.resolvedAt ? (
                <p className="text-xs text-ink-muted">{fmt(c.resolvedBy, { name: complaint.resolverName ?? c.someone, when: formatDateTimeIST(complaint.resolvedAt, locale) })}</p>
              ) : null}
            </section>
          ) : null}
        </div>

        {/* The side column: actions, then the timeline they add to, so it is as tall as the main column. */}
        <div className="space-y-5 self-start">
          <aside className={card} aria-labelledby="complaint-actions-title">
            <h2 id="complaint-actions-title" className="font-semibold">
              {c.actionsTitle}
            </h2>
            <ComplaintActions complaintId={complaint.id} status={complaint.status} moveAction={moveComplaintAction} noteAction={complaintNoteAction} t={c} te={t.errors} />
          </aside>
          <section aria-labelledby="complaint-timeline-title" className={card}>
            <h2 id="complaint-timeline-title" className="font-semibold">
              {c.timeline}
            </h2>
            <ol className="divide-y divide-border" data-testid="complaint-timeline">
              {complaint.events.map((event) => (
                <li key={event.id} className="space-y-1 py-3">
                  <p className="text-sm font-semibold">{c.events[event.event]}</p>
                  {event.note ? <p className="text-sm whitespace-pre-line">{event.note}</p> : null}
                  <p className="text-xs text-ink-muted">
                    {event.authorName ?? c.someone} · {formatDateTimeIST(event.createdAt, locale)}
                  </p>
                </li>
              ))}
            </ol>
          </section>
        </div>
      </div>
    </div>
  );
}

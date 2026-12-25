import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ClipboardPlus, Phone, UserPlus } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { fmt } from "@/lib/i18n/format";
import { requirePermission } from "@/lib/auth/guards";
import { hasPermission, seesFullPhones } from "@/lib/auth/permissions";
import { maskPhone } from "@/lib/auth/phone";
import { getLeadForAdmin, listLeadAssignees } from "@/lib/data/admin-leads";
import { assignLeadAction, leadFollowUpAction, leadNoteAction, leadStatusAction, revealLeadPhoneAction } from "@/lib/actions/admin-leads";
import { OPEN_LEAD_STATUSES } from "@/lib/admin/lead-filters";
import type { LeadStatus } from "@/lib/db/schema/enums";
import { dateToIstLocal } from "@/lib/validation/lead";
import { isAppError } from "@/lib/errors";
import { formatDateTimeIST } from "@/lib/utils/dates";
import { telHref } from "@/lib/support/links";
import { buttonVariants } from "@/components/ui/button";
import { PiiReveal } from "@/components/admin/kit/pii-reveal";
import { LeadStatusChip } from "@/components/admin/lead-status-chip";
import { LeadAssign, LeadFollowUpForm, LeadNoteForm, LeadStatusControls } from "@/components/admin/lead-actions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: `${t.admin.ld.title} · ${t.admin.title}` };
}

const card = "space-y-3 rounded-(--radius-lg) border border-border bg-surface p-4";
const OPEN: readonly LeadStatus[] = OPEN_LEAD_STATUSES;

/**
 * One lead for staff (AC-T23, 09 §6.7b): what they asked, then assign, status, follow-up, notes and
 * the convert actions. Outside the staff member's cities → 404.
 */
export default async function AdminLeadPage({ params }: PageProps<"/[locale]/admin/leads/[id]">) {
  const [{ id }, t, locale] = await Promise.all([params, getDictionary(), getLocale()]);
  const session = await requirePermission("lead.view", locale);
  const actor = session.actor;

  let lead;
  try {
    lead = await getLeadForAdmin(actor, id);
  } catch (error) {
    if (isAppError(error) && error.code === "NOT_FOUND") notFound();
    throw error;
  }

  const l = t.admin.ld;
  const k = t.admin.kit;
  const canManage = hasPermission(actor, "lead.manage", lead.city);
  const open = OPEN.includes(lead.status);
  const assignees = canManage ? await listLeadAssignees(actor, lead.city) : [];
  const canBook = open && canManage && hasPermission(actor, "booking.create_assisted");
  const canOnboard = open && canManage && hasPermission(actor, "partner.onboard_assisted");
  const serviceName = lead.service ? (locale === "hi" ? lead.service.nameHi : lead.service.nameEn) : null;
  const utm = lead.utm ? Object.entries(lead.utm).map(([key, value]) => `${key.replace(/^utm_/, "")}: ${value}`) : [];

  const details: [string, React.ReactNode][] = [
    [l.colReceived, formatDateTimeIST(lead.createdAt, locale)],
    [l.type, l.types[lead.type]],
    [l.source, l.sources[lead.source]],
    ...(serviceName ? ([[l.colService, serviceName]] as [string, React.ReactNode][]) : []),
    [l.colCity, lead.city ?? l.noCity],
    ...(lead.email ? ([[l.email, lead.email]] as [string, React.ReactNode][]) : []),
    [l.message, lead.message ? <span className="whitespace-pre-line">{lead.message}</span> : <span className="text-ink-muted">—</span>],
    ...(utm.length ? ([[l.utm, utm.join(" · ")]] as [string, React.ReactNode][]) : []),
    [l.colAssignee, lead.assigneeName ?? <span className="text-ink-muted">{l.unassigned}</span>],
    [l.colFollowUp, lead.followUpAt ? formatDateTimeIST(lead.followUpAt, locale) : <span className="text-ink-muted">—</span>],
    ...(lead.closedReason ? ([[l.closedReason, lead.closedReason]] as [string, React.ReactNode][]) : []),
  ];

  return (
    <div className="space-y-5">
      <Link href={`/${locale}/admin/leads`} className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-navy-700 hover:underline">
        <ArrowLeft aria-hidden="true" className="size-4" />
        {l.back}
      </Link>

      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="flex flex-wrap items-center gap-2 text-2xl font-bold">
            {lead.name}
            <span data-testid="lead-status">
              <LeadStatusChip status={lead.status} label={l.statuses[lead.status]} />
            </span>
          </h1>
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-muted">
            <span>{l.types[lead.type]}</span>
            {seesFullPhones(actor) ? (
              <a href={telHref(lead.phone)} className="inline-flex min-h-11 items-center gap-1 font-semibold text-navy-700 tabular-nums hover:underline">
                <Phone aria-hidden="true" className="size-4" />
                {lead.phone}
              </a>
            ) : (
              <PiiReveal masked={maskPhone(lead.phone)} target={lead.id} action={revealLeadPhoneAction} labels={k} />
            )}
          </p>
        </div>
        {canBook || canOnboard ? (
          <div className="flex flex-wrap gap-2" data-testid="lead-convert">
            {canOnboard && lead.type === "partner_enquiry" ? (
              <Link href={`/${locale}/admin/partners/new?lead=${lead.id}`} className={buttonVariants({ variant: "primary", size: "sm" })}>
                <UserPlus aria-hidden="true" />
                {l.convertPartner}
              </Link>
            ) : null}
            {canBook && lead.type !== "partner_enquiry" ? (
              <Link href={`/${locale}/admin/bookings/new?lead=${lead.id}`} className={buttonVariants({ variant: "primary", size: "sm" })}>
                <ClipboardPlus aria-hidden="true" />
                {l.convertBooking}
              </Link>
            ) : null}
          </div>
        ) : null}
      </header>

      {lead.status === "converted" ? (
        <p role="note" className="rounded-md bg-green-50 p-3 text-sm font-semibold text-green-700" data-testid="lead-converted">
          {lead.convertedBookingId ? (
            <Link href={`/${locale}/admin/bookings/${lead.convertedBookingId}`} className="hover:underline">
              {fmt(l.convertedBooking, { code: lead.bookingCode ?? "" })}
            </Link>
          ) : lead.convertedMechanicId ? (
            <Link href={`/${locale}/admin/partners/${lead.convertedMechanicId}`} className="hover:underline">
              {l.convertedPartner}
            </Link>
          ) : null}
        </p>
      ) : null}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1fr_22rem]">
        <div className="space-y-5">
          <section aria-labelledby="lead-details-title" className={card}>
            <h2 id="lead-details-title" className="font-semibold">
              {l.details}
            </h2>
            <dl className="grid grid-cols-[7rem_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm sm:grid-cols-[10rem_minmax(0,1fr)]" data-testid="lead-details">
              {details.map(([label, value]) => (
                <div key={label} className="contents">
                  <dt className="text-ink-muted">{label}</dt>
                  <dd className="font-medium wrap-break-word">{value}</dd>
                </div>
              ))}
            </dl>
          </section>

          <section aria-labelledby="lead-notes-title" className={card}>
            <h2 id="lead-notes-title" className="font-semibold">
              {l.notes}
            </h2>
            {canManage ? <LeadNoteForm leadId={lead.id} action={leadNoteAction} t={l} te={t.errors} /> : null}
            {lead.notes.length === 0 ? (
              <p className="text-sm text-ink-muted">{l.noNotes}</p>
            ) : (
              <ul className="divide-y divide-border" data-testid="lead-notes">
                {lead.notes.map((note) => (
                  <li key={note.id} className="space-y-1 py-3">
                    <p className="text-sm whitespace-pre-line">{note.body}</p>
                    <p className="text-xs text-ink-muted">
                      {note.authorName ?? l.someone} · {formatDateTimeIST(note.createdAt, locale)}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        {canManage ? (
          <div className="space-y-5">
            <section aria-labelledby="lead-assign-title" className={card}>
              <h2 id="lead-assign-title" className="font-semibold">
                {l.assignee}
              </h2>
              <LeadAssign leadId={lead.id} assigneeId={lead.assigneeId} meId={actor.userId} options={assignees} action={assignLeadAction} t={l} te={t.errors} />
            </section>
            {lead.status !== "converted" ? (
              <section aria-labelledby="lead-status-title" className={card}>
                <h2 id="lead-status-title" className="font-semibold">
                  {l.status}
                </h2>
                <LeadStatusControls leadId={lead.id} status={lead.status} action={leadStatusAction} t={l} te={t.errors} />
                {open ? (
                  <LeadFollowUpForm
                    leadId={lead.id}
                    current={lead.followUpAt ? dateToIstLocal(lead.followUpAt) : null}
                    min={dateToIstLocal(new Date())}
                    action={leadFollowUpAction}
                    t={l}
                    te={t.errors}
                  />
                ) : null}
              </section>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}

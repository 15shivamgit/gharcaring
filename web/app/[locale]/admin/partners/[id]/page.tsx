import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CheckCircle2, Info, Phone, Star } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { fmt } from "@/lib/i18n/format";
import { requirePermission } from "@/lib/auth/guards";
import { canApprovePartner, hasPermission } from "@/lib/auth/permissions";
import { getSetting } from "@/lib/data/settings";
import { getPartnerForAdmin } from "@/lib/data/mechanics";
import { listBookingsForAdmin } from "@/lib/data/bookings";
import { listAuditForTarget, type AuditView } from "@/lib/data/audit";
import { listReviewsForAdmin } from "@/lib/data/reviews";
import { getPartnerPerformance, listMechanicActions, type MechanicActionView } from "@/lib/data/mechanic-performance";
import { isPaused } from "@/lib/partners/performance";
import { documentTypes, type DocumentType } from "@/lib/db/schema/enums";
import { requiredDocuments } from "@/lib/mechanics/application";
import { isAppError } from "@/lib/errors";
import { countComplaintsFor } from "@/lib/data/complaints";
import { telHref } from "@/lib/support/links";
import { formatDateIST, formatDateTimeIST, formatDayIST } from "@/lib/utils/dates";
import { formatINR } from "@/lib/utils/money";
import { StatusChip } from "@/components/shared/status-chip";
import { PartnerStatusChip } from "@/components/admin/partner-status-chip";
import { PartnerDocuments, type PartnerDocumentItem } from "@/components/admin/partner-documents";
import { PartnerActions } from "@/components/admin/partner-actions";
import { ReviewSummary } from "@/components/reviews/review-summary";
import { ReviewModeration } from "@/components/reviews/review-moderation";
import { PartnerPerformance } from "@/components/admin/partner-performance";
import { QualityActions } from "@/components/admin/quality-actions";
import { AccountDeletedNote } from "@/components/admin/account-deleted-note";
import { UserDataExport } from "@/components/admin/user-data-export";
import { PrivacyRequestsPanel } from "@/components/admin/privacy-requests-panel";
import { MessageChoicesNote } from "@/components/admin/message-choices-note";
import { messageChoiceTimes } from "@/lib/data/message-choices";
import { exportUserDataAction } from "@/lib/actions/admin-exports";
import { WorkingHoursSummary } from "@/components/partner/working-hours-summary";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: `${t.admin.pt.title} · ${t.admin.title}` };
}

const JOBS_SHOWN = 10;

type AuditPayload = { reason?: string | null; rejectDocs?: string[] };

/**
 * Staff partner detail (P3-T05, FR-D-04, 08-screens §1.5): profile, skills, documents with a
 * viewer, the actions for the current status, latest jobs, rating, the latest reviews with Hide /
 * Show (P6-T07) and the audit history. Working technicians also get the Performance section, the
 * Quality actions card and its history (AC-T06).
 * After assisted onboarding (P3-T14, `?onboarded=1`) it says what to tell the mechanic; a number
 * that already had an application lands here with `?existing=1`. A new in-house technician
 * (P3-T15, `?added=1`) gets the same note; in-house pages show the store instead of payout.
 */
export default async function AdminPartnerPage({ params, searchParams }: PageProps<"/[locale]/admin/partners/[id]">) {
  const [{ id }, query, t, locale] = await Promise.all([params, searchParams, getDictionary(), getLocale()]);
  const session = await requirePermission("partner.view", locale); // session first: keeps the build away from the DB
  let partner;
  try {
    partner = await getPartnerForAdmin(session.actor, id);
  } catch (error) {
    if (isAppError(error) && error.code === "NOT_FOUND") notFound();
    throw error;
  }
  const working = partner.status === "approved" || partner.status === "suspended";
  const [jobs, audit, reviewList, fieldCanApprove, performance, qualityHistory, complaintCount, slotsEnabled] = await Promise.all([
    // Their jobs are bookings: only for staff who may see bookings (AC-T01).
    hasPermission(session.actor, "booking.view") ? listBookingsForAdmin(session.actor, { mechanicId: partner.id, pageSize: JOBS_SHOWN }) : null,
    listAuditForTarget(session.actor, "mechanics", partner.id),
    listReviewsForAdmin(session.actor, partner.id),
    getSetting("field_can_approve"),
    working ? getPartnerPerformance(session.actor, partner.id) : null,
    working ? listMechanicActions(session.actor, partner.id) : [],
    countComplaintsFor(session.actor, { mechanicId: partner.id }),
    getSetting("slots_enabled"),
  ]);
  const q = t.admin.quality;
  const pausedUntil = isPaused(partner.dispatchPausedUntil, new Date()) ? partner.dispatchPausedUntil : null;
  const historyLabel = (a: MechanicActionView) => (a.type === "pause" && a.until ? fmt(q.types.pause, { time: formatDateTimeIST(a.until, locale) }) : q.types[a.type]);
  const p = t.admin.pt;
  const name = partner.fullName ?? partner.phone;
  // What this staff member may do here (AC-T01); the actions and services check again.
  const city = partner.baseCity;
  const may = {
    approve: canApprovePartner(session.actor, fieldCanApprove, city),
    reject: hasPermission(session.actor, "partner.approve", city),
    suspend: hasPermission(session.actor, "partner.suspend", city),
    moderate: hasPermission(session.actor, "quality.reviews_moderate"),
  };

  // Required documents for the chosen ID (even when missing), then anything else uploaded.
  const required = requiredDocuments(partner.idKind);
  const docItems: PartnerDocumentItem[] = documentTypes
    .filter((type) => required.includes(type) || partner.documents.some((d) => d.docType === type))
    .map((type) => {
      const doc = partner.documents.find((d) => d.docType === type);
      return { type, label: p.docTypes[type], fileId: doc?.fileId ?? null, status: doc?.status ?? null, note: doc?.reviewNote ?? null };
    });
  const uploaded = docItems.filter((d) => d.fileId).map((d) => ({ type: d.type, label: d.label }));

  const payout = [
    partner.upiId ? fmt(p.payoutUpi, { upi: partner.upiId }) : null,
    partner.bankAccountNumberLast4
      ? fmt(p.payoutBank, { name: partner.bankAccountName ?? "—", last4: partner.bankAccountNumberLast4, ifsc: partner.bankIfsc ?? "—" })
      : null,
  ].filter((line): line is string => Boolean(line));

  const auditLabel = (e: AuditView) => {
    const verb = e.action.replace(/^mechanic\./, ""); // mechanic.approve → approve
    return verb !== "other" && verb in p.auditActions ? p.auditActions[verb as keyof typeof p.auditActions] : fmt(p.auditActions.other, { action: e.action });
  };
  const auditLines = (e: AuditView) => {
    const payload = (e.payload ?? {}) as AuditPayload;
    const lines: string[] = [];
    if (payload.reason) lines.push(fmt(p.auditReason, { reason: payload.reason }));
    const docs = (payload.rejectDocs ?? []).filter((d): d is DocumentType => (documentTypes as readonly string[]).includes(d));
    if (docs.length) lines.push(fmt(p.auditDocs, { docs: docs.map((d) => p.docTypes[d]).join(", ") }));
    return lines;
  };

  const inHouse = partner.employmentType === "in_house";
  const profileRows: [string, string][] = [
    [p.experience, partner.experienceYears !== null ? fmt(p.experienceYears, { n: partner.experienceYears }) : "—"],
    [p.city, partner.baseCity ?? "—"],
    [p.radius, fmt(p.radiusKm, { n: partner.serviceRadiusKm })],
    [p.languages, partner.languages.map((l) => t.partner.onb.languageNames[l as keyof typeof t.partner.onb.languageNames] ?? l).join(", ") || "—"],
    // Salaried in-house technicians have a store instead of payout details (P3-T15).
    inHouse ? [p.store, partner.store?.name ?? "—"] : [p.payout, payout.join(" · ") || p.payoutNone],
  ];
  if (partner.bio) profileRows.push([p.bio, partner.bio]);
  if (partner.reviewedAt) profileRows.push([p.reviewed, fmt(p.reviewedBy, { name: partner.reviewerName ?? "—", date: formatDateTimeIST(partner.reviewedAt, locale) })]);
  if (partner.onboardedByName) profileRows.push([p.onboardedBy, partner.onboardedByName]);
  const ob = t.admin.ob;
  const notice =
    query.onboarded === "1" && partner.status === "pending_review"
      ? "onboarded"
      : query.existing === "1"
        ? "existing"
        : query.added === "1" && inHouse
          ? "added"
          : null;

  return (
    <div className="space-y-5">
      <Link href={`/${locale}/admin/partners`} className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-navy-700 hover:underline">
        <ArrowLeft aria-hidden="true" className="size-4" />
        {p.back}
      </Link>

      <header className="flex flex-wrap items-center gap-4">
        <span className="size-16 shrink-0 overflow-hidden rounded-full bg-navy-50">
          {partner.avatarFileId ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={`/api/files/${partner.avatarFileId}`} alt="" className="size-full object-cover" />
          ) : (
            <span aria-hidden="true" className="grid size-full place-items-center text-xl font-bold text-navy-700">
              {name.slice(0, 1).toUpperCase()}
            </span>
          )}
        </span>
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold">{name}</h1>
            <span data-testid="partner-status">
              <PartnerStatusChip status={partner.status} label={p.statuses[partner.status]} />
            </span>
            {inHouse ? (
              <span className="rounded-full bg-navy-50 px-2.5 py-1 text-xs font-semibold text-navy-700" data-testid="partner-in-house">
                {partner.store ? fmt(p.inHouseAt, { store: partner.store.name }) : p.inHouse}
              </span>
            ) : null}
          </div>
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-muted">
            {partner.anonymisedAt ? null : (
              <a href={telHref(partner.phone)} className="inline-flex items-center gap-1 font-semibold text-navy-700 tabular-nums hover:underline">
                <Phone aria-hidden="true" className="size-4" />
                {partner.phone}
              </a>
            )}
            <span>
              {partner.submittedAt
                ? fmt(p.appliedOn, { date: formatDateIST(partner.submittedAt, locale) })
                : fmt(p.registeredOn, { date: formatDateIST(partner.createdAt, locale) })}
            </span>
            {complaintCount !== null ? (
              <Link href={`/${locale}/admin/complaints?status=all&mechanic=${partner.id}`} className="font-semibold text-navy-700 hover:underline" data-testid="complaints-count-link">
                {fmt(t.admin.cp.countLink, { n: complaintCount })}
              </Link>
            ) : null}
          </p>
        </div>
      </header>

      <AccountDeletedNote deletedAt={partner.deletedAt} anonymisedAt={partner.anonymisedAt} locale={locale} t={t.admin.privacy} />

      {notice === "onboarded" ? (
        <div className="space-y-2 rounded-(--radius-lg) border-2 border-green-700 bg-green-50 p-4" role="status" data-testid="onboarded-notice">
          <p className="flex items-center gap-2 font-bold text-green-700">
            <CheckCircle2 aria-hidden="true" className="size-5 shrink-0" />
            {ob.submittedTitle}
          </p>
          <p className="text-sm">{ob.submittedBody}</p>
          <p className="text-sm font-semibold">{fmt(ob.tellThem, { name, phone: partner.phone })}</p>
          <a href="#partner-actions" className="inline-flex min-h-11 items-center font-semibold text-navy-700 underline underline-offset-4">
            {ob.toActions}
          </a>
        </div>
      ) : notice === "added" ? (
        <div className="space-y-2 rounded-(--radius-lg) border-2 border-green-700 bg-green-50 p-4" role="status" data-testid="added-notice">
          <p className="flex items-center gap-2 font-bold text-green-700">
            <CheckCircle2 aria-hidden="true" className="size-5 shrink-0" />
            {t.admin.ih.addedTitle}
          </p>
          <p className="text-sm">{fmt(t.admin.ih.addedBody, { name, store: partner.store?.name ?? "—" })}</p>
          <p className="text-sm font-semibold">{fmt(ob.tellThem, { name, phone: partner.phone })}</p>
        </div>
      ) : notice === "existing" ? (
        <div className="flex gap-2 rounded-(--radius-lg) border-2 border-amber-800 bg-amber-100 p-4 text-amber-800" role="status" data-testid="existing-notice">
          <Info aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
          <p>
            <strong className="block">{ob.existingTitle}</strong>
            {ob.existingBody}
          </p>
        </div>
      ) : null}

      {partner.status === "rejected" && partner.rejectionReason ? (
        <div className="rounded-(--radius-lg) border-2 border-amber-800 bg-amber-100 p-4 text-amber-800" data-testid="partner-rejection">
          <p className="text-sm font-bold">{p.rejectionReason}</p>
          <p>{partner.rejectionReason}</p>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <div className="min-w-0 space-y-5 lg:col-span-2">
          {inHouse && partner.documents.length === 0 ? null : (
            <section aria-labelledby="partner-docs" className="space-y-3 rounded-(--radius-lg) border border-border bg-surface p-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 id="partner-docs" className="font-semibold">
                  {p.documentsTitle}
                </h2>
                <span className="text-sm text-ink-muted" data-testid="partner-id-kind">
                  {partner.idKind ? fmt(p.idKind, { kind: t.partner.onb.idKinds[partner.idKind] }) : p.idKindNone}
                </span>
              </div>
              <PartnerDocuments items={docItems} t={p} />
            </section>
          )}

          <section aria-labelledby="partner-profile" className="space-y-3 rounded-(--radius-lg) border border-border bg-surface p-4">
            <h2 id="partner-profile" className="font-semibold">
              {p.profileTitle}
            </h2>
            <dl className="grid grid-cols-1 gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
              {profileRows.map(([label, value]) => (
                <div key={label}>
                  <dt className="text-ink-muted">{label}</dt>
                  <dd className="font-medium whitespace-pre-line">{value}</dd>
                </div>
              ))}
            </dl>
            <div className="space-y-2 border-t border-border pt-3">
              <h3 className="text-sm font-semibold">{p.skillsTitle}</h3>
              {partner.skills.length ? (
                <ul className="flex flex-wrap gap-2" data-testid="partner-skills">
                  {partner.skills.map((s) => (
                    <li key={s.categoryId} className="rounded-full bg-navy-50 px-3 py-1 text-sm font-medium text-navy-700">
                      {locale === "hi" ? s.nameHi : s.nameEn}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-ink-muted">{p.noSkills}</p>
              )}
            </div>
            <div className="space-y-2 border-t border-border pt-3">
              <h3 className="text-sm font-semibold">{t.partner.schedule.title}</h3>
              <WorkingHoursSummary off={partner.weeklyOff} enabled={slotsEnabled} slotLabels={t.slots} locale={locale} t={t.partner.schedule} />
            </div>
          </section>

          {performance ? (
            <PartnerPerformance
              {...performance}
              settingsHref={hasPermission(session.actor, "settings.edit") ? `/${locale}/admin/settings?tab=quality` : null}
              t={q}
            />
          ) : null}

          {jobs ? (
            <section aria-labelledby="partner-jobs" className="space-y-3 rounded-(--radius-lg) border border-border bg-surface p-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 id="partner-jobs" className="font-semibold">
                  {p.jobsTitle}
                </h2>
                {jobs.total > 0 ? <span className="text-sm text-ink-muted">{fmt(p.jobsCount, { shown: jobs.items.length, total: jobs.total })}</span> : null}
              </div>
              {jobs.items.length === 0 ? (
                <p className="text-sm text-ink-muted">{p.jobsEmpty}</p>
              ) : (
                <ul className="divide-y divide-border" data-testid="partner-jobs">
                  {jobs.items.map((j) => (
                    <li key={j.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                      <span className="min-w-0">
                        <Link href={`/${locale}/admin/bookings/${j.id}`} className="font-semibold text-navy-700 tabular-nums hover:underline">
                          {j.code}
                        </Link>
                        <span className="text-ink-muted">
                          {" "}
                          · {locale === "hi" ? j.category.nameHi : j.category.nameEn} · {formatDayIST(j.scheduledDate, locale)}
                        </span>
                      </span>
                      <span className="flex items-center gap-3">
                        <span className="tabular-nums">{formatINR(j.totalDuePaise, locale)}</span>
                        <StatusChip status={j.status} label={t.status[j.status]} />
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ) : null}
        </div>

        <div className="min-w-0 space-y-5">
          <div id="partner-actions" className="scroll-mt-20">
            <PartnerActions mechanicId={partner.id} name={name} status={partner.status} documents={uploaded} may={may} t={p} te={t.errors} />
          </div>

          {partner.status === "approved" && may.suspend ? (
            <QualityActions mechanicId={partner.id} name={name} pausedUntil={pausedUntil} locale={locale} t={q} te={t.errors} />
          ) : null}

          {working ? (
            <section aria-labelledby="partner-quality-history" className="space-y-3 rounded-(--radius-lg) border border-border bg-surface p-4">
              <h2 id="partner-quality-history" className="font-semibold">
                {q.historyTitle}
              </h2>
              {qualityHistory.length === 0 ? (
                <p className="text-sm text-ink-muted">{q.historyEmpty}</p>
              ) : (
                <ol className="space-y-3" data-testid="quality-history">
                  {qualityHistory.map((a) => (
                    <li key={a.id} className="border-l-2 border-border pl-3 text-sm" data-type={a.type}>
                      <p>
                        <span className="font-semibold">{historyLabel(a)}</span>
                        {a.byName ? <span className="text-ink-muted"> · {fmt(q.by, { name: a.byName })}</span> : null}
                      </p>
                      {a.reason ? <p className="whitespace-pre-line text-ink-muted">{a.reason}</p> : null}
                      {a.type === "warning" ? (
                        <p className="text-xs text-ink-muted">{a.seenAt ? fmt(q.seen, { time: formatDateTimeIST(a.seenAt, locale) }) : q.notSeen}</p>
                      ) : null}
                      <p className="text-xs text-ink-muted">{formatDateTimeIST(a.createdAt, locale)}</p>
                    </li>
                  ))}
                </ol>
              )}
            </section>
          ) : null}

          <section aria-labelledby="partner-ratings" className="space-y-2 rounded-(--radius-lg) border border-border bg-surface p-4">
            <h2 id="partner-ratings" className="font-semibold">
              {p.ratingsTitle}
            </h2>
            <p className="flex items-center gap-2 text-sm font-semibold">
              <Star aria-hidden="true" className="size-4 text-orange-700" />
              {partner.ratingCount > 0 ? fmt(p.ratingsSummary, { avg: partner.ratingAvg.toFixed(1), count: partner.ratingCount }) : p.ratingsNone}
            </p>
            <p className="text-sm">{fmt(p.jobsCompleted, { n: partner.jobsCompleted })}</p>
          </section>

          <section aria-labelledby="partner-reviews" className="space-y-3 rounded-(--radius-lg) border border-border bg-surface p-4">
            <h2 id="partner-reviews" className="font-semibold">
              {p.reviewsTitle}
            </h2>
            {reviewList.length === 0 ? (
              <p className="text-sm text-ink-muted">{p.reviewsEmpty}</p>
            ) : (
              <ul className="space-y-4" data-testid="admin-reviews">
                {reviewList.map((r) => (
                  <li key={r.bookingId} className="space-y-2 border-l-2 border-border pl-3" data-testid="admin-review" data-hidden={r.isHidden}>
                    {r.isHidden ? <span className="inline-block rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">{p.reviewHidden}</span> : null}
                    <ReviewSummary rating={r.rating} tags={r.tags} comment={r.comment} t={t.reviews} />
                    <p className="text-xs text-ink-muted">
                      {r.customerName ?? r.customerPhone}
                      {" · "}
                      <Link href={`/${locale}/admin/bookings/${r.bookingId}`} className="font-medium text-navy-700 tabular-nums hover:underline">
                        {r.code}
                      </Link>
                      {" · "}
                      {locale === "hi" ? r.category.nameHi : r.category.nameEn} · {formatDateIST(r.createdAt, locale)}
                    </p>
                    {may.moderate ? <ReviewModeration bookingId={r.bookingId} hidden={r.isHidden} t={p} te={t.errors} /> : null}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-labelledby="partner-audit" className="space-y-3 rounded-(--radius-lg) border border-border bg-surface p-4">
            <h2 id="partner-audit" className="font-semibold">
              {p.auditTitle}
            </h2>
            {audit.length === 0 ? (
              <p className="text-sm text-ink-muted">{p.auditEmpty}</p>
            ) : (
              <ol className="space-y-3" data-testid="partner-audit">
                {audit.map((e) => (
                  <li key={e.id} className="border-l-2 border-border pl-3 text-sm" data-action={e.action}>
                    <p>
                      <span className="font-semibold">{auditLabel(e)}</span>
                      <span className="text-ink-muted"> · {fmt(p.auditBy, { name: e.adminName })}</span>
                    </p>
                    {auditLines(e).map((line) => (
                      <p key={line} className="text-ink-muted">
                        {line}
                      </p>
                    ))}
                    <p className="text-xs text-ink-muted">{formatDateTimeIST(e.createdAt, locale)}</p>
                  </li>
                ))}
              </ol>
            )}
          </section>

          {/* Privacy last in the side column (one column inside), so it fills the space beside
              Performance and Jobs. Its heading keeps the log's h3 from skipping a level (P8-T11). */}
          {hasPermission(session.actor, "privacy.requests") ? (
            <section aria-labelledby="partner-privacy" className="space-y-4 rounded-(--radius-lg) border border-border bg-surface p-4">
              <h2 id="partner-privacy" className="font-semibold">
                {t.admin.privacy.title}
              </h2>
              <MessageChoicesNote times={await messageChoiceTimes(partner.id)} partner locale={locale} t={t.admin.privacy} />
              <UserDataExport userId={partner.id} action={exportUserDataAction} t={t.admin.privacy} />
              <PrivacyRequestsPanel actor={session.actor} userId={partner.id} locale={locale} t={t.admin.pr} te={t.errors} />
            </section>
          ) : null}
        </div>
      </div>

    </div>
  );
}

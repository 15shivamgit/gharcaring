import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { requirePermission } from "@/lib/auth/guards";
import { getStaffMember } from "@/lib/data/admin-staff";
import { deactivateStaffAction, reactivateStaffAction, resetStaffMfaAction, updateStaffAction } from "@/lib/actions/admin-staff";
import { staffCitiesText, staffCityOptions } from "@/lib/admin/staff";
import { isAppError } from "@/lib/errors";
import { formatDateIST, formatDateTimeIST } from "@/lib/utils/dates";
import { fmt } from "@/lib/i18n/format";
import { cn } from "@/lib/utils/cn";
import { FormMessage } from "@/components/auth/form-message";
import { StaffForm } from "@/components/admin/staff-form";
import { StaffAccessActions } from "@/components/admin/staff-access-actions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: `${t.admin.sf.detailTitle} · ${t.admin.title}` };
}

/**
 * One staff member (AC-T17, 09 §6.8): who, role and cities (editable), and their access —
 * deactivate / reactivate, reset two-step sign-in. Your own access is read-only here.
 */
export default async function AdminStaffMemberPage({ params, searchParams }: PageProps<"/[locale]/admin/staff/[id]">) {
  const [{ id }, query, t, locale] = await Promise.all([params, searchParams, getDictionary(), getLocale()]);
  const session = await requirePermission("staff.manage", locale);
  const row = await getStaffMember(session.actor, id).catch((error: unknown) => {
    if (isAppError(error) && error.code === "NOT_FOUND") notFound();
    throw error;
  });
  const s = t.admin.sf;
  const self = row.userId === session.actor.userId;

  return (
    <div className="space-y-5">
      <Link href={`/${locale}/admin/staff`} className="inline-flex items-center gap-1 text-sm font-semibold text-navy-700 hover:underline">
        <ArrowLeft aria-hidden="true" className="size-4" />
        {s.back}
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold break-words">{row.name || row.phone}</h1>
          <p className="text-sm text-ink-muted">
            {s.roles[row.staffRole]} · <span className="tabular-nums">{row.phone}</span>
          </p>
        </div>
        <span
          className={cn("inline-flex rounded-full px-2.5 py-0.5 text-sm font-semibold", row.isActive ? "bg-green-50 text-green-700" : "bg-red-50 text-red-600")}
          data-testid="staff-status"
        >
          {row.isActive ? s.active : s.inactive}
        </span>
      </div>

      {query.invited === "1" ? (
        <div data-testid="staff-invited">
          <FormMessage tone="success">{fmt(s.invitedNotice, { name: row.name || row.phone, phone: row.phone })}</FormMessage>
        </div>
      ) : null}

      <dl className="grid grid-cols-1 gap-3 rounded-(--radius-lg) border border-border bg-surface p-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <dt className="text-ink-muted">{s.cities}</dt>
          <dd>{staffCitiesText(row.cities, locale, s.allCities)}</dd>
        </div>
        <div>
          <dt className="text-ink-muted">{s.mfa}</dt>
          <dd data-testid="staff-mfa">{row.mfaEnabled ? s.mfaOn : s.mfaOff}</dd>
        </div>
        <div>
          <dt className="text-ink-muted">{s.lastActive}</dt>
          <dd>{row.lastActiveAt ? formatDateTimeIST(row.lastActiveAt, locale) : s.never}</dd>
        </div>
        <div>
          <dt className="text-ink-muted">{s.since}</dt>
          <dd>
            {formatDateIST(row.createdAt, locale)}
            {row.invitedByName ? ` · ${s.invitedBy}: ${row.invitedByName}` : ""}
          </dd>
        </div>
      </dl>

      {self ? (
        <p className="rounded-(--radius-lg) border border-border bg-surface p-4 text-sm" data-testid="staff-self">
          {s.self}
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_22rem] xl:items-start">
          <section aria-labelledby="staff-access-title" className="space-y-3 rounded-(--radius-lg) border border-border bg-surface p-4">
            <h2 id="staff-access-title" className="font-semibold">
              {s.accessTitle}
            </h2>
            <StaffForm
              mode="edit"
              userId={row.userId}
              initial={{ staffRole: row.staffRole, cities: row.cities }}
              action={updateStaffAction}
              cityOptions={staffCityOptions(locale)}
              t={s}
              te={t.errors}
            />
          </section>
          <section aria-labelledby="staff-account-title" className="space-y-3 rounded-(--radius-lg) border border-border bg-surface p-4">
            <h2 id="staff-account-title" className="font-semibold">
              {s.accountTitle}
            </h2>
            <StaffAccessActions
              userId={row.userId}
              isActive={row.isActive}
              mfaEnabled={row.mfaEnabled}
              deactivateAction={deactivateStaffAction}
              reactivateAction={reactivateStaffAction}
              resetMfaAction={resetStaffMfaAction}
              t={s}
              te={t.errors}
            />
          </section>
        </div>
      )}
    </div>
  );
}

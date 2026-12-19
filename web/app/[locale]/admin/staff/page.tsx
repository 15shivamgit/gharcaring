import type { Metadata } from "next";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { requirePermission } from "@/lib/auth/guards";
import { listStaff, type StaffRow } from "@/lib/data/admin-staff";
import { inviteStaffAction } from "@/lib/actions/admin-staff";
import { staffCitiesText, staffCityOptions } from "@/lib/admin/staff";
import { formatDateTimeIST } from "@/lib/utils/dates";
import { cn } from "@/lib/utils/cn";
import { DataTable, type Column } from "@/components/admin/kit/data-table";
import { StaffForm } from "@/components/admin/staff-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: `${t.admin.sf.title} · ${t.admin.title}` };
}

/**
 * Staff & roles (AC-T17, 09 §6.8), super admins only: everyone on staff, and the invite form.
 * A row opens the staff page (role, cities, deactivate, reset two-step sign-in).
 */
export default async function AdminStaffPage() {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  const session = await requirePermission("staff.manage", locale);
  const rows = await listStaff(session.actor);
  const s = t.admin.sf;
  const base = `/${locale}/admin/staff`;

  const columns: Column<StaffRow>[] = [
    {
      key: "name",
      header: s.name,
      locked: true,
      cell: (r) => (
        <span>
          <span className="font-medium">{r.name || "—"}</span>
          <span className="block text-xs text-ink-muted tabular-nums">{r.phone}</span>
        </span>
      ),
    },
    { key: "role", header: s.role, cell: (r) => s.roles[r.staffRole] },
    {
      key: "status",
      header: s.status,
      cell: (r) => (
        <span
          className={cn(
            "inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap",
            r.isActive ? "bg-green-50 text-green-700" : "bg-red-50 text-red-600",
          )}
          data-state={r.isActive ? "active" : "inactive"}
        >
          {r.isActive ? s.active : s.inactive}
        </span>
      ),
    },
    { key: "cities", header: s.cities, cell: (r) => staffCitiesText(r.cities, locale, s.allCities) },
    { key: "mfa", header: s.mfa, cell: (r) => (r.mfaEnabled ? s.mfaOn : s.mfaOff) },
    { key: "lastActive", header: s.lastActive, className: "whitespace-nowrap", cell: (r) => (r.lastActiveAt ? formatDateTimeIST(r.lastActiveAt, locale) : s.never) },
    { key: "invitedBy", header: s.invitedBy, cell: (r) => r.invitedByName || "—" },
  ];

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div>
        <h1 className="text-2xl font-bold">{s.title}</h1>
        <p className="text-sm text-ink-muted">{s.intro}</p>
      </div>

      <section aria-labelledby="staff-invite-title" className="space-y-3 rounded-(--radius-lg) border border-border bg-surface p-4">
        <div>
          <h2 id="staff-invite-title" className="font-semibold">
            {s.inviteTitle}
          </h2>
          <p className="text-xs text-ink-muted">{s.inviteIntro}</p>
        </div>
        <StaffForm mode="invite" base={base} action={inviteStaffAction} cityOptions={staffCityOptions(locale)} t={s} te={t.errors} />
      </section>

      <DataTable id="staff" label={s.title} columns={columns} rows={rows} rowKey={(r) => r.userId} rowHref={(r) => `${base}/${r.userId}`} labels={t.admin.kit} testId="staff-list" />
    </div>
  );
}

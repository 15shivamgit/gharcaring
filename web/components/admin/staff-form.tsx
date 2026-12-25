"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { UserPlus } from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";
import { staffRoles, type StaffRole } from "@/lib/db/schema/enums";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/auth/form-message";
import { useRunner, type RunnerResult } from "@/components/admin/kit/use-runner";

/*
 * Staff & roles (AC-T17, 09 §6.8). "invite": number, name, role and cities → the new staff page.
 * "edit": role and cities of someone on staff. The fields stay disabled until hydrated, so a choice
 * made before React takes over isn't reset by it.
 */

type Sf = Messages["admin"]["sf"];
type Access = { staffRole: StaffRole; cities: string[] };
type InviteAction = (input: Access & { phone: string; fullName: string }) => Promise<RunnerResult & { id?: string }>;
type EditAction = (id: string, input: Access) => Promise<RunnerResult>;

const input = "h-11 w-full rounded-[10px] border border-border bg-surface px-3 text-sm text-ink focus:border-navy-700";

export function StaffForm(
  props: {
    /** Our cities: the stored English name and the label in this language. */
    cityOptions: { value: string; label: string }[];
    t: Sf;
    te: Messages["errors"];
  } & ({ mode: "invite"; base: string; action: InviteAction } | { mode: "edit"; userId: string; initial: Access; action: EditAction }),
) {
  const { cityOptions, t, te } = props;
  const hydrated = useHydrated();
  const router = useRouter();
  const { pending, error, run } = useRunner(te);
  const initial = props.mode === "edit" ? props.initial : { staffRole: "ops_agent" as StaffRole, cities: [] };
  const [phone, setPhone] = useState("");
  const [fullName, setFullName] = useState("");
  const [staffRole, setStaffRole] = useState<StaffRole>(initial.staffRole);
  const [cities, setCities] = useState<string[]>(initial.cities);
  const [saved, setSaved] = useState(false);
  const created = useRef<string | undefined>(undefined);
  const invite = props.mode === "invite";

  return (
    <form
      className="space-y-4"
      data-testid={invite ? "staff-invite" : "staff-access"}
      onSubmit={(event) => {
        event.preventDefault();
        setSaved(false);
        if (props.mode === "invite") {
          const { action, base } = props;
          run(
            async () => {
              const result = await action({ phone, fullName, staffRole, cities });
              if (result.ok) created.current = result.id;
              return result;
            },
            () => router.push(`${base}/${created.current ?? ""}?invited=1`),
          );
        } else {
          const { action, userId } = props;
          run(
            () => action(userId, { staffRole, cities }),
            () => setSaved(true),
          );
        }
      }}
    >
      <fieldset disabled={!hydrated || pending} className="grid grid-cols-1 min-w-0 gap-4 lg:grid-cols-2 lg:items-start">
        {invite ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:col-span-2">
            <label className="block space-y-1 text-sm font-medium">
              <span>{t.phone}</span>
              <input
                type="tel"
                inputMode="numeric"
                autoComplete="off"
                required
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
                className={input}
              />
            </label>
            <label className="block space-y-1 text-sm font-medium">
              <span>{t.name}</span>
              <input required minLength={2} maxLength={80} value={fullName} onChange={(event) => setFullName(event.target.value)} className={input} />
            </label>
          </div>
        ) : null}
        <div className="space-y-1">
          <label className="block space-y-1 text-sm font-medium">
            <span>{t.role}</span>
            <select value={staffRole} onChange={(event) => setStaffRole(event.target.value as StaffRole)} aria-describedby="staff-role-help" className={input}>
              {staffRoles.map((role) => (
                <option key={role} value={role}>
                  {t.roles[role]}
                </option>
              ))}
            </select>
          </label>
          <p id="staff-role-help" className="text-xs text-ink-muted">
            {t.roleHelp[staffRole]}
          </p>
        </div>
        <fieldset className="min-w-0 space-y-2" aria-describedby="staff-cities-hint">
          <legend className="text-sm font-medium">{t.cities}</legend>
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            {cityOptions.map((city) => (
              <label key={city.value} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={cities.includes(city.value)}
                  onChange={(event) => setCities(event.target.checked ? [...cities, city.value] : cities.filter((c) => c !== city.value))}
                  className="size-5 accent-navy-700"
                />
                {city.label}
              </label>
            ))}
          </div>
          <p id="staff-cities-hint" className="text-xs text-ink-muted">
            {t.citiesHint}
          </p>
        </fieldset>
      </fieldset>
      {error ? <FormMessage tone="error">{error}</FormMessage> : null}
      {saved ? <FormMessage tone="success">{t.saved}</FormMessage> : null}
      <Button type="submit" variant={invite ? "primary" : "outline"} size="sm" disabled={pending || !hydrated} aria-busy={pending}>
        {invite ? <UserPlus aria-hidden="true" /> : null}
        {pending ? (invite ? t.inviting : t.saving) : invite ? t.invite : t.save}
      </Button>
    </form>
  );
}

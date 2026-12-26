"use client";

import { useRef, useState, useTransition } from "react";
import Link from "next/link";
import { CheckCircle2, Loader2, MessageSquareOff, Search, UserPlus, UserRound } from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";
import type { Locale } from "@/lib/i18n/config";
import type { TimeSlot, BookingStatus } from "@/lib/db/schema/enums";
import type { LocalizedText } from "@/lib/db/schema";
import { fmt } from "@/lib/i18n/format";
import { formatDayIST } from "@/lib/utils/dates";
import { formatINR } from "@/lib/utils/money";
import { assistedSources, ISSUE_NOTE_MAX } from "@/lib/validation/booking";
import {
  createAssistedBookingAction,
  lookupCallerAction,
  type AssistedBookingResult,
} from "@/lib/actions/admin-bookings";
import type { CallerLookup } from "@/lib/data/admin-customers";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/auth/form-message";
import { DateSlotPicker, firstOpenDate, type LabelledDay } from "@/components/booking/date-slot-picker";
import { cn } from "@/lib/utils/cn";
import { visitsLeft } from "@/lib/plans/purchase";
import { planDay, planName } from "@/lib/plans/view";

/*
 * Staff books for a caller (P2-T14, 06 §11): number → customer card → address → service +
 * problem → date/slot → source → create. The server re-checks everything (adminCreateBooking).
 */

type Service = { id: string; name: LocalizedText; commonIssues: LocalizedText[]; inspectionFeePaise: number };
type Source = (typeof assistedSources)[number];
type Problem = keyof Messages["errors"] | "invalidPhone" | "missing";

/** What the page fills in: `phone` is 10 digits. */
export type AssistedPrefill = { phone?: string; fullName?: string; serviceId?: string | null; note?: string | null; city?: string | null; leadId?: string };

const input =
  "h-11 w-full rounded-[10px] border border-border bg-surface px-3 text-sm text-ink focus:border-navy-700 aria-invalid:border-red-600";
const card = "space-y-3 rounded-(--radius-lg) border border-border bg-surface p-4";
const emptyAddress = { label: "Home", line1: "", landmark: "", area: "", city: "", pincode: "" };

export function AssistedBookingForm({
  locale,
  services,
  cities,
  days,
  t,
  tPicker,
  slotLabels,
  statusLabels,
  te,
  initial,
}: {
  locale: Locale;
  services: Service[];
  cities: string[];
  days: LabelledDay[];
  t: Messages["admin"]["nb"];
  tPicker: Messages["book"];
  slotLabels: Record<TimeSlot, string>;
  statusLabels: Record<BookingStatus, string>;
  te: Messages["errors"];
  /**
   * Filled in beforehand: the number from a customer's profile ("New phone booking", AC-T05), or a
   * lead's number, name, service and message ("Create phone booking", AC-T23 — the booking then
   * marks the lead converted).
   */
  initial?: AssistedPrefill;
}) {
  const [phone, setPhone] = useState(initial?.phone ?? "");
  const [leadId, setLeadId] = useState(initial?.leadId ?? null);
  const [caller, setCaller] = useState<CallerLookup | null>(null);
  const [fullName, setFullName] = useState("");
  const [consent, setConsent] = useState(false);
  const [addressId, setAddressId] = useState<string>("new");
  const [address, setAddress] = useState({ ...emptyAddress, city: initial?.city && cities.includes(initial.city) ? initial.city : (cities[0] ?? "") });
  const [serviceId, setServiceId] = useState(initial?.serviceId && services.some((s) => s.id === initial.serviceId) ? initial.serviceId : "");
  const [issues, setIssues] = useState<string[]>([]);
  const [note, setNote] = useState((initial?.note ?? "").slice(0, ISSUE_NOTE_MAX));
  const [date, setDate] = useState(() => firstOpenDate(days) ?? days[0]?.date ?? "");
  const [slot, setSlot] = useState<TimeSlot | undefined>(undefined);
  const [source, setSource] = useState<Source>("phone");
  // P9-T09 (06 §18.3): the plan staff ticked (off by default; another home or service = not ticked).
  const [planFor, setPlanFor] = useState<string | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [tried, setTried] = useState(false);
  const [done, setDone] = useState<(Extract<AssistedBookingResult, { ok: true }> & { phone: string }) | null>(null);
  const [looking, startLookup] = useTransition();
  const [creating, startCreate] = useTransition();
  const requestId = useRef<string>(crypto.randomUUID());
  const sending = useRef(false);

  const service = services.find((s) => s.id === serviceId);
  const plan = caller?.found && addressId !== "new" ? caller.plans.find((p) => p.addressId === addressId && p.categoryId === serviceId) : undefined;
  const usePlan = plan !== undefined && planFor === plan.customerPlanId;
  const needsName = caller !== null && (!caller.found || !caller.fullName);
  const needsConsent = caller !== null && (!caller.found || !caller.hasConsent);
  const bookable = caller !== null && (!caller.found || caller.bookable);
  const problemText = (p: Problem) => (p === "invalidPhone" ? t.invalidPhone : p === "missing" ? t.missing : te[p]);

  function reset() {
    setCaller(null);
    setFullName("");
    setConsent(false);
    setAddressId("new");
    setAddress({ ...emptyAddress, city: cities[0] ?? "" });
    setServiceId("");
    setIssues([]);
    setNote("");
    setSlot(undefined);
    setSource("phone");
    setPlanFor(null);
    setProblem(null);
    setTried(false);
    requestId.current = crypto.randomUUID();
  }

  function lookup(e: React.FormEvent) {
    e.preventDefault();
    setProblem(null);
    setDone(null);
    startLookup(async () => {
      try {
        const result = await lookupCallerAction(phone);
        if (!result.ok) {
          setCaller(null);
          setProblem(result.code === "VALIDATION" ? "invalidPhone" : result.code in te ? (result.code as keyof Messages["errors"]) : "generic");
          return;
        }
        const c = result.caller;
        setCaller(c);
        setTried(false);
        setFullName(c.found ? (c.fullName ?? "") : leadId ? (initial?.fullName ?? "") : "");
        setConsent(false);
        setAddressId(c.found && c.addresses[0] ? c.addresses[0].id : "new");
        requestId.current = crypto.randomUUID();
      } catch {
        setProblem(navigator.onLine ? "generic" : "network");
      }
    });
  }

  const missing = {
    name: needsName && fullName.trim().length < 2,
    consent: needsConsent && !consent,
    address: addressId === "new" && (!address.line1.trim() || !address.area.trim() || !address.city || !/^[1-9][0-9]{5}$/.test(address.pincode.replace(/\s+/g, ""))),
    service: !serviceId,
    slot: !slot || !date,
  };
  const bad = (key: keyof typeof missing) => tried && missing[key];

  function create() {
    setTried(true);
    setProblem(null);
    if (!caller || !bookable) return;
    if (Object.values(missing).some(Boolean)) return setProblem("missing");
    if (sending.current) return;
    sending.current = true;
    startCreate(async () => {
      try {
        const result = await createAssistedBookingAction({
          phone: caller.phone,
          fullName: needsName ? fullName : null,
          verbalConsent: needsConsent ? consent : false,
          addressId: addressId === "new" ? null : addressId,
          newAddress: addressId === "new" ? { ...address, landmark: address.landmark || null } : undefined,
          categoryId: serviceId,
          scheduledDate: date,
          timeSlot: slot,
          issueTags: issues,
          issueNote: note,
          source,
          clientRequestId: requestId.current,
          leadId,
          customerPlanId: usePlan ? plan.customerPlanId : null,
        });
        if (!result.ok) {
          setProblem(result.code in te ? (result.code as keyof Messages["errors"]) : "generic");
          return;
        }
        setDone({ ...result, phone: caller.phone });
        setLeadId(null);
        reset();
        setPhone("");
      } catch {
        setProblem(navigator.onLine ? "generic" : "network");
      } finally {
        sending.current = false;
      }
    });
  }

  if (done) {
    return (
      <section role="status" aria-labelledby="nb-done" className={cn(card, "border-green-700")} data-testid="assisted-done">
        <h2 id="nb-done" className="flex items-center gap-2 text-lg font-bold text-green-700">
          <CheckCircle2 aria-hidden="true" className="size-6" />
          {fmt(t.doneTitle, { code: done.code })}
        </h2>
        <p className="text-sm">{fmt(done.newCustomer ? t.doneNew : t.doneExisting, { phone: done.phone })}</p>
        <p className="flex items-start gap-2 rounded-md bg-amber-50 p-3 text-sm" data-testid="sms-status">
          <MessageSquareOff aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-amber-800" />
          {t.smsStatus}
        </p>
        <div className="flex flex-wrap gap-3">
          <Link href={`/${locale}/admin/bookings/${done.id}`} className="inline-flex h-11 items-center rounded-[10px] bg-navy-700 px-4 text-sm font-semibold text-on-strong hover:brightness-90">
            {t.open}
          </Link>
          <Button variant="outline" size="sm" className="h-11" onClick={() => setDone(null)}>
            {t.another}
          </Button>
        </div>
      </section>
    );
  }

  return (
    <div className="space-y-5 lg:grid lg:grid-cols-2 lg:items-start lg:gap-5 lg:space-y-0">
      {/* Alone (before the caller is found) the caller card takes the full row, not half of it. */}
      <section aria-labelledby="nb-caller" className={cn(card, !(caller && bookable) && "lg:col-span-2")}>
        <h2 id="nb-caller" className="font-semibold">
          {t.stepCaller}
        </h2>
        {leadId ? (
          <p className="rounded-md bg-blue-50 p-3 text-sm text-ink" data-testid="from-lead">
            {t.fromLead}
          </p>
        ) : null}
        <form onSubmit={lookup} className="flex flex-wrap items-end gap-2">
          <label className="min-w-56 flex-1 space-y-1 text-sm font-medium lg:max-w-xl">
            <span>{t.phone}</span>
            <input
              type="tel"
              inputMode="numeric"
              autoComplete="off"
              value={phone}
              onChange={(e) => {
                setPhone(e.target.value);
                if (caller) setCaller(null);
              }}
              placeholder={t.phoneHint}
              maxLength={16}
              className={input}
            />
          </label>
          <Button type="submit" size="sm" className="h-11" disabled={looking || phone.replace(/\D/g, "").length < 10}>
            {looking ? <Loader2 aria-hidden="true" className="animate-spin" /> : <Search aria-hidden="true" />}
            {looking ? t.finding : t.find}
          </Button>
        </form>
        {problem && !caller ? <FormMessage tone="error">{problemText(problem)}</FormMessage> : null}

        {caller ? (
          <div className="space-y-3 rounded-md bg-navy-50 p-3" data-testid="caller-card">
            {caller.found ? (
              <>
                <p className="flex items-center gap-2 font-semibold">
                  <UserRound aria-hidden="true" className="size-5 text-navy-700" />
                  {t.existing}: {caller.fullName ?? "—"} · <span className="tabular-nums">{caller.phone}</span>
                </p>
                {!caller.bookable ? <FormMessage tone="error">{caller.blocked ? t.customerBlocked : t.notBookable}</FormMessage> : null}
                <p className="text-sm text-ink-muted">{fmt(t.bookingsCount, { n: caller.bookingCount })}</p>
                {caller.recent.length > 0 ? (
                  <div>
                    <p className="text-xs font-semibold text-ink-muted uppercase">{t.recent}</p>
                    <ul className="text-sm">
                      {caller.recent.map((b) => (
                        <li key={b.id}>
                          <Link href={`/${locale}/admin/bookings/${b.id}`} className="font-medium text-navy-700 tabular-nums hover:underline">
                            {b.code}
                          </Link>{" "}
                          · {locale === "hi" ? b.categoryHi : b.categoryEn} · {formatDayIST(b.scheduledDate, locale)} {slotLabels[b.timeSlot]} · {statusLabels[b.status]}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </>
            ) : (
              <p className="flex items-center gap-2 font-semibold">
                <UserPlus aria-hidden="true" className="size-5 text-navy-700" />
                {t.newCustomer}
              </p>
            )}
            {bookable && needsName ? (
              <label className="block space-y-1 text-sm font-medium">
                <span>{t.name}</span>
                <input value={fullName} onChange={(e) => setFullName(e.target.value)} maxLength={120} className={input} aria-invalid={bad("name") || undefined} />
                {bad("name") ? <span className="block text-xs font-semibold text-red-600">{te.NAME_REQUIRED}</span> : null}
              </label>
            ) : null}
            {bookable && needsConsent ? (
              <div className={cn("space-y-2 rounded-md border bg-surface p-3", bad("consent") ? "border-red-600" : "border-border")}>
                <p className="text-xs font-semibold text-ink-muted uppercase">{t.consentTitle}</p>
                <p className="text-sm italic">{t.consentScript}</p>
                <label className="flex items-center gap-3 text-sm font-semibold">
                  <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="size-5 accent-navy-700" />
                  {t.consentLabel}
                </label>
              </div>
            ) : null}
          </div>
        ) : null}
      </section>

      {caller && bookable ? (
        <>
          <section aria-labelledby="nb-address" className={cn(card, bad("address") && "border-red-600")}>
            <h2 id="nb-address" className="font-semibold">
              {t.stepAddress}
            </h2>
            <fieldset className="space-y-2">
              <legend className="sr-only">{t.stepAddress}</legend>
              {caller.found
                ? caller.addresses.map((a) => (
                    <label key={a.id} className="flex cursor-pointer items-start gap-3 rounded-md border border-border p-3 text-sm has-checked:border-navy-700 has-checked:bg-navy-50">
                      <input type="radio" name="address" checked={addressId === a.id} onChange={() => setAddressId(a.id)} className="mt-1 size-4 accent-navy-700" />
                      <span>
                        <span className="block font-semibold">{a.label}</span>
                        {[a.line1, a.landmark, a.area, `${a.city} ${a.pincode}`].filter(Boolean).join(", ")}
                      </span>
                    </label>
                  ))
                : null}
              <label className="flex cursor-pointer items-center gap-3 rounded-md border border-border p-3 text-sm font-semibold has-checked:border-navy-700 has-checked:bg-navy-50">
                <input type="radio" name="address" checked={addressId === "new"} onChange={() => setAddressId("new")} className="size-4 accent-navy-700" />
                {t.newAddress}
              </label>
            </fieldset>
            {addressId === "new" ? (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {(
                  [
                    ["line1", t.line1, 255],
                    ["landmark", t.landmark, 120],
                    ["area", t.area, 120],
                  ] as const
                ).map(([key, label, max]) => (
                  <label key={key} className={cn("space-y-1 text-sm font-medium", key === "line1" && "sm:col-span-2")}>
                    <span>{label}</span>
                    <input value={address[key]} onChange={(e) => setAddress({ ...address, [key]: e.target.value })} maxLength={max} className={input} />
                  </label>
                ))}
                <label className="space-y-1 text-sm font-medium">
                  <span>{t.city}</span>
                  <select value={address.city} onChange={(e) => setAddress({ ...address, city: e.target.value })} className={input}>
                    {cities.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1 text-sm font-medium">
                  <span>{t.pincode}</span>
                  <input inputMode="numeric" value={address.pincode} onChange={(e) => setAddress({ ...address, pincode: e.target.value })} maxLength={7} className={input} />
                </label>
                <label className="space-y-1 text-sm font-medium">
                  <span>{t.addressLabel}</span>
                  <input value={address.label} onChange={(e) => setAddress({ ...address, label: e.target.value })} maxLength={40} className={input} />
                </label>
                <p className="text-xs text-ink-muted sm:col-span-2">{t.mapLater}</p>
              </div>
            ) : null}
          </section>

          <section aria-labelledby="nb-service" className={cn(card, bad("service") && "border-red-600")}>
            <h2 id="nb-service" className="font-semibold">
              {t.stepService}
            </h2>
            <label className="block space-y-1 text-sm font-medium">
              <span>{t.service}</span>
              <select
                value={serviceId}
                onChange={(e) => {
                  setServiceId(e.target.value);
                  setIssues([]);
                }}
                className={input}
              >
                <option value="">{t.pickService}</option>
                {services.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name[locale] || s.name.en} · {formatINR(s.inspectionFeePaise, locale)}
                  </option>
                ))}
              </select>
            </label>
            {plan ? (
              <label className="flex cursor-pointer items-start gap-3 rounded-md border border-green-700 bg-green-50 p-3 text-sm" data-testid="nb-plan">
                <input
                  type="checkbox"
                  checked={usePlan}
                  onChange={(e) => setPlanFor(e.target.checked ? plan.customerPlanId : null)}
                  className="mt-0.5 size-4 shrink-0 accent-green-700"
                />
                <span>
                  <span className="block font-semibold text-green-700">{fmt(t.usePlan, { left: visitsLeft(plan) })}</span>
                  <span className="block text-ink-muted">{fmt(t.planOf, { name: planName(plan, locale), date: planDay(plan.endsOn, locale) })}</span>
                </span>
              </label>
            ) : null}
            {service ? (
              <div className="space-y-2">
                <p className="text-sm font-medium">{t.issues}</p>
                <div className="flex flex-wrap gap-2">
                  {service.commonIssues.map((issue) => {
                    const label = issue[locale] || issue.en;
                    const on = issues.includes(issue.en);
                    return (
                      <button
                        key={issue.en}
                        type="button"
                        aria-pressed={on}
                        onClick={() => setIssues(on ? issues.filter((i) => i !== issue.en) : [...issues, issue.en])}
                        className={cn(
                          "min-h-10 rounded-full border px-3 text-sm font-medium",
                          on ? "border-navy-700 bg-navy-700 text-on-strong" : "border-border bg-surface text-ink hover:bg-navy-50",
                        )}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}
            <label className="block space-y-1 text-sm font-medium">
              <span>{t.note}</span>
              <textarea
                rows={2}
                maxLength={500}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                className="w-full rounded-[10px] border border-border bg-surface px-3 py-2 text-sm text-ink focus:border-navy-700"
              />
            </label>
          </section>

          <section aria-labelledby="nb-when" className={cn(card, bad("slot") && "border-red-600")}>
            <h2 id="nb-when" className="font-semibold">
              {t.stepWhen}
            </h2>
            <DateSlotPicker
              days={days}
              date={date}
              slot={slot}
              onDate={(d) => {
                setDate(d);
                setSlot(undefined);
              }}
              onSlot={setSlot}
              slotLabels={slotLabels}
              t={tPicker}
              name="nb-slot"
            />
          </section>

          <section aria-labelledby="nb-source" className={card}>
            <h2 id="nb-source" className="font-semibold">
              {t.stepSource}
            </h2>
            <fieldset className="flex flex-wrap gap-2">
              <legend className="sr-only">{t.stepSource}</legend>
              {assistedSources.map((s) => (
                <label key={s} className="flex cursor-pointer items-center gap-2 rounded-full border border-border px-4 py-2 text-sm font-medium has-checked:border-navy-700 has-checked:bg-navy-50">
                  <input type="radio" name="source" checked={source === s} onChange={() => setSource(s)} className="size-4 accent-navy-700" />
                  {t.sources[s]}
                </label>
              ))}
            </fieldset>
          </section>

          <div className="space-y-2 lg:col-start-2">
            {problem ? <FormMessage tone="error">{problemText(problem)}</FormMessage> : null}
            <Button block onClick={create} disabled={creating} aria-busy={creating}>
              {creating ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
              {creating ? t.creating : t.create}
            </Button>
          </div>
        </>
      ) : null}
    </div>
  );
}

"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CalendarCheck, Loader2 } from "lucide-react";
import { addressSummary } from "@/lib/address/display";
import type { TimeSlot } from "@/lib/db/schema/enums";
import type { Locale } from "@/lib/i18n/config";
import type { Messages } from "@/lib/i18n/messages";
import type { DayOption } from "@/lib/booking/days";
import { clearDraft, loadDraft, updateDraft, type BookingDraft } from "@/lib/booking/draft";
import { clearPhotos, listPhotos } from "@/lib/booking/photo-store";
import { confirmBookingAction } from "@/lib/actions/bookings";
import { track } from "@/lib/analytics/track";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import type { PickerAddress } from "@/components/address/address-picker";
import { Button, buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { FormMessage } from "@/components/auth/form-message";
import { cn } from "@/lib/utils/cn";

type Props = {
  service: { id: string; slug: string; name: string; fee: string };
  days: (DayOption & { label: string })[];
  slotLabels: Record<TimeSlot, string>;
  issueLabels: Record<string, string>;
  addresses: PickerAddress[];
  hrefs: { stepOne: string; stepTwo: string; bookings: string; detail: string };
  locale: Locale;
  t: Messages["book"];
  te: Messages["errors"];
  feeLabel: string;
};

type Problem = keyof Messages["errors"] | "needSlot";

/** Wizard step 3: date pills, slot cards, summary, sticky Confirm (P2-T06, wireframe "Book step 3"). */
export function SlotStep(props: Props) {
  const hydrated = useHydrated();
  if (!hydrated) return <Skeleton className="h-72 w-full" />;
  return <SlotForm {...props} />;
}

function firstOpenDate(days: DayOption[]): string | undefined {
  return days.find((d) => d.slots.some((s) => s.available))?.date;
}

function SlotForm({ service, days, slotLabels, issueLabels, addresses, hrefs, locale, t, te, feeLabel }: Props) {
  const router = useRouter();
  const [draft, setDraft] = useState<BookingDraft>(() => loadDraft(service.slug));
  const address = addresses.find((a) => a.id === draft.addressId);
  const stepOneDone = draft.issues.length > 0 || draft.note.trim().length >= 3;

  const validDate = days.some((d) => d.date === draft.date) ? draft.date : firstOpenDate(days);
  const [date, setDate] = useState(validDate ?? days[0]?.date ?? "");
  const day = days.find((d) => d.date === date);
  const slotOpen = (slot: string | undefined) => day?.slots.some((s) => s.slot === slot && s.available) ?? false;
  const [slot, setSlot] = useState<string | undefined>(slotOpen(draft.slot) ? draft.slot : undefined);

  const [problem, setProblem] = useState<Problem | null>(null);
  const [photoCount, setPhotoCount] = useState(0);
  const [pending, startTransition] = useTransition();
  const sending = useRef(false);

  useEffect(() => {
    listPhotos(service.slug)
      .then((p) => setPhotoCount(p.length))
      .catch(() => {});
  }, [service.slug]);

  if (!stepOneDone || !address) {
    return (
      <div className="space-y-3">
        <FormMessage tone="error">{t.missingStep}</FormMessage>
        <Link href={stepOneDone ? hrefs.stepTwo : hrefs.stepOne} className={buttonVariants({ variant: "primary" })}>
          {t.back}
        </Link>
      </div>
    );
  }

  function pickDate(next: string) {
    setDate(next);
    setProblem(null);
    const keep = days.find((d) => d.date === next)?.slots.some((s) => s.slot === slot && s.available);
    if (!keep) setSlot(undefined);
    setDraft(updateDraft(service.slug, { date: next, slot: keep ? slot : undefined }));
  }

  function pickSlot(next: string) {
    setSlot(next);
    setProblem(null);
    setDraft(updateDraft(service.slug, { date, slot: next }));
  }

  function confirm() {
    if (sending.current) return; // a second tap before React re-renders
    if (!slot || !slotOpen(slot)) return setProblem("needSlot");
    sending.current = true;
    setProblem(null);
    startTransition(async () => {
      try {
        const form = new FormData();
        form.set("categoryId", service.id);
        form.set("addressId", address!.id);
        form.set("scheduledDate", date);
        form.set("timeSlot", slot);
        for (const issue of draft.issues) form.append("issueTags", issue);
        form.set("issueNote", draft.note);
        form.set("clientRequestId", draft.requestId);
        const photos = await listPhotos(service.slug).catch(() => []);
        photos.forEach((p, i) => form.append("photos", p.blob, `photo-${i + 1}.${p.blob.type === "image/jpeg" ? "jpg" : "webp"}`));

        const result = await confirmBookingAction(form);
        if (!result.ok) {
          sending.current = false;
          if (result.code === "SLOT_UNAVAILABLE") {
            setSlot(undefined);
            router.refresh(); // fresh availability from the server
          }
          setProblem(result.code in te ? (result.code as keyof Messages["errors"]) : "generic");
          return;
        }
        track("booking_confirmed", { service: service.slug, photos: result.photosSaved });
        clearDraft(service.slug);
        await clearPhotos(service.slug).catch(() => {});
        router.replace(`${hrefs.detail}/${result.id}?booked=1${result.photosFailed ? "&photos=failed" : ""}`);
      } catch {
        sending.current = false;
        setProblem(navigator.onLine ? "generic" : "network");
      }
    });
  }

  const problemText = [...draft.issues.map((i) => issueLabels[i] ?? i), draft.note.trim()].filter(Boolean).join(" · ");

  return (
    <div className="space-y-6">
      <fieldset className="space-y-3">
        <legend className="text-lg font-semibold">{t.dateLabel}</legend>
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:px-0">
          {days.map((d) => {
            const open = d.slots.some((s) => s.available);
            const on = d.date === date;
            return (
              <button
                key={d.date}
                type="button"
                aria-pressed={on}
                onClick={() => pickDate(d.date)}
                className={cn(
                  "min-h-12 shrink-0 rounded-full border-2 px-4 text-sm font-semibold whitespace-nowrap",
                  on ? "border-navy-700 bg-navy-700 text-white" : "border-border bg-surface text-ink hover:border-navy-700",
                  !open && !on && "text-ink-subtle",
                )}
              >
                {d.label}
              </button>
            );
          })}
        </div>
      </fieldset>

      <fieldset className="space-y-3">
        <legend className="text-lg font-semibold">{t.timeLabel}</legend>
        {day && !day.slots.some((s) => s.available) ? <p className="text-sm text-ink-muted">{t.noSlotsDay}</p> : null}
        <div className="grid grid-cols-2 gap-3">
          {day?.slots.map((s) => (
            <label
              key={s.slot}
              className={cn(
                "flex min-h-16 flex-col justify-center rounded-[var(--radius-lg)] border-2 px-4 py-3",
                !s.available && "cursor-not-allowed border-border bg-navy-50 text-ink-subtle",
                s.available && slot === s.slot && "cursor-pointer border-navy-700 bg-navy-50",
                s.available && slot !== s.slot && "cursor-pointer border-border bg-surface hover:border-navy-700",
              )}
            >
              <input
                type="radio"
                name="timeSlot"
                value={s.slot}
                checked={slot === s.slot}
                disabled={!s.available}
                onChange={() => pickSlot(s.slot)}
                className="sr-only"
              />
              <span className="font-semibold">{slotLabels[s.slot]}</span>
              {!s.available ? <span className="text-xs">{t.slotFull}</span> : null}
            </label>
          ))}
        </div>
      </fieldset>

      <section aria-labelledby="summary-title" className="space-y-3 rounded-[var(--radius-lg)] border border-border bg-surface p-4">
        <h2 id="summary-title" className="font-semibold">
          {t.summaryTitle}
        </h2>
        <dl className="space-y-2 text-sm" data-testid="booking-summary">
          <Row label={t.summaryService} value={service.name} />
          <Row label={t.summaryProblem} value={problemText} edit={{ href: hrefs.stepOne, label: t.edit }} />
          {photoCount > 0 ? <Row label={t.detailPhotos} value={String(photoCount)} /> : null}
          <Row label={t.summaryAddress} value={addressSummary(address, locale)} edit={{ href: hrefs.stepTwo, label: t.edit }} />
          <Row label={t.summaryWhen} value={slot ? `${day?.label ?? date} · ${slotLabels[slot as TimeSlot]}` : "—"} />
        </dl>
        <div className="flex items-baseline justify-between border-t border-border pt-3">
          <span className="font-semibold">{feeLabel}</span>
          <span className="text-lg font-bold">{service.fee}</span>
        </div>
        <p className="text-xs text-ink-muted">{t.feeNote}</p>
      </section>

      <div className="sticky bottom-20 z-10 space-y-2 bg-bg/95 pt-2 pb-1 md:bottom-4">
        {problem ? (
          <FormMessage tone="error">
            {problem === "needSlot" ? t.needSlot : te[problem]}{" "}
            {problem === "DUPLICATE_REQUEST" ? (
              <Link href={hrefs.bookings} className="font-semibold underline">
                {t.myBookings}
              </Link>
            ) : null}
          </FormMessage>
        ) : null}
        <Button type="button" variant="cta" block size="lg" onClick={confirm} disabled={pending} aria-busy={pending}>
          {pending ? <Loader2 aria-hidden="true" className="animate-spin" /> : <CalendarCheck aria-hidden="true" />}
          {pending ? t.confirming : t.confirm}
        </Button>
      </div>
    </div>
  );
}

function Row({ label, value, edit }: { label: string; value: string; edit?: { href: string; label: string } }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <dt className="text-ink-muted">{label}</dt>
        <dd className="font-medium text-ink">{value || "—"}</dd>
      </div>
      {edit ? (
        <Link href={edit.href} className="shrink-0 text-sm font-semibold text-navy-700 hover:underline">
          {edit.label}
        </Link>
      ) : null}
    </div>
  );
}

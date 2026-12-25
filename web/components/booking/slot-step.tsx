"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useOffline } from "next/offline";
import { CalendarCheck, Loader2 } from "lucide-react";
import { addressSummary } from "@/lib/address/display";
import type { TimeSlot } from "@/lib/db/schema/enums";
import type { Locale } from "@/lib/i18n/config";
import type { Messages } from "@/lib/i18n/messages";
import { clearDraft, loadDraft, updateDraft, type BookingDraft } from "@/lib/booking/draft";
import { clearPhotos, listPhotos } from "@/lib/booking/photo-store";
import { confirmBookingAction } from "@/lib/actions/bookings";
import { trackConfirmed } from "@/lib/analytics/funnel";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import type { PickerAddress } from "@/components/address/address-picker";
import { Button, buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { FormMessage } from "@/components/auth/form-message";
import { DateSlotPicker, firstOpenDate, isSlotOpen, type LabelledDay } from "./date-slot-picker";
import { markFull } from "@/lib/booking/days";
import { StepViewed } from "./step-viewed";
import { CouponField, type AppliedCoupon } from "./coupon-field";
import { PlanVisitChoice, type PlanChoice } from "@/components/plans/plan-visit-choice";
import { daysUpTo } from "@/lib/plans/purchase";
import { formatINR } from "@/lib/utils/money";
import { fmt } from "@/lib/i18n/format";

type Props = {
  service: { id: string; slug: string; name: string; fee: string; feePaise: number };
  days: LabelledDay[];
  slotLabels: Record<TimeSlot, string>;
  issueLabels: Record<string, string>;
  addresses: PickerAddress[];
  hrefs: { stepOne: string; stepTwo: string; bookings: string; detail: string };
  locale: Locale;
  t: Messages["book"];
  te: Messages["errors"];
  feeLabel: string;
  /** "Your unpaid ₹49 late-cancel fee … will be added to this booking's bill" (P7-T08, 06 §7), when one will be carried. */
  carriedNote?: string | null;
  /** P9-T01: the coupon box's texts; null = no coupons for this service (a scrap pickup). */
  tc: Messages["coupon"] | null;
  /** P9-T04 (06 §3.2): Full "date|slot" keys per lower-cased city; the chosen address picks its list. */
  fullByCity?: Record<string, string[]>;
  /** P9-T09 (06 §18.3): the usable plan for this service at each address (by id). */
  planByAddress?: Record<string, PlanChoice>;
};

type Problem = keyof Messages["errors"] | "needSlot";

/** Wizard step 3: date pills, slot cards, summary, sticky Confirm (P2-T06, wireframe "Book step 3"). */
export function SlotStep(props: Props) {
  const hydrated = useHydrated();
  if (!hydrated) return <Skeleton className="h-72 w-full" />;
  return <SlotForm {...props} />;
}

function SlotForm({ service, days: allDays, slotLabels, issueLabels, addresses, hrefs, locale, t, te, feeLabel, carriedNote, tc, fullByCity, planByAddress }: Props) {
  const router = useRouter();
  const offline = useOffline(); // P6-T08: booking needs the network
  const [draft, setDraft] = useState<BookingDraft>(() => loadDraft(service.slug));
  const address = addresses.find((a) => a.id === draft.addressId);
  const openDays = markFull(allDays, address ? fullByCity?.[address.city.toLowerCase()] : undefined);
  // P9-T09: a plan visit can't be after the plan's last day; no open day left = no plan choice.
  const plan = address ? planByAddress?.[address.id] : undefined;
  const planDays = plan ? daysUpTo(openDays, plan.endsOn) : [];
  const planOffered = plan !== undefined && firstOpenDate(planDays) !== undefined;
  const [usePlan, setUsePlan] = useState(true);
  const onPlan = planOffered && usePlan;
  const days = onPlan ? planDays : openDays;
  const stepOneDone = draft.issues.length > 0 || draft.note.trim().length >= 3;

  const validDate = days.some((d) => d.date === draft.date) ? draft.date : firstOpenDate(days);
  const [date, setDate] = useState(validDate ?? days[0]?.date ?? "");
  const day = days.find((d) => d.date === date);
  const slotOpen = (slot: string | undefined) => isSlotOpen(days, date, slot);
  const [slot, setSlot] = useState<string | undefined>(slotOpen(draft.slot) ? draft.slot : undefined);

  const [problem, setProblem] = useState<Problem | null>(null);
  const [coupon, setCoupon] = useState<AppliedCoupon | null>(null);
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

  function togglePlan(next: boolean) {
    setUsePlan(next);
    setProblem(null);
    if (!next) return;
    setCoupon(null); // a plan visit takes no coupon (06 §18.3)
    if (!isSlotOpen(planDays, date, slot)) {
      const first = planDays.some((d) => d.date === date) ? date : (firstOpenDate(planDays) ?? date);
      setDate(first);
      setSlot(undefined);
      setDraft(updateDraft(service.slug, { date: first, slot: undefined }));
    }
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
        if (onPlan) form.set("customerPlanId", plan!.customerPlanId);
        else if (coupon) form.set("couponCode", coupon.code);
        const photos = await listPhotos(service.slug).catch(() => []);
        photos.forEach((p, i) => form.append("photos", p.blob, `photo-${i + 1}.${p.blob.type === "image/jpeg" ? "jpg" : "webp"}`));

        const result = await confirmBookingAction(form);
        if (!result.ok) {
          sending.current = false;
          if (result.code === "SLOT_UNAVAILABLE" || result.code === "SLOT_FULL") {
            setSlot(undefined);
            router.refresh(); // fresh availability from the server
          }
          setProblem(result.code in te ? (result.code as keyof Messages["errors"]) : "generic");
          return;
        }
        trackConfirmed(service.slug, address!.city, { photos: result.photosSaved, ...(onPlan ? { method: "plan" } : {}) });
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
    <div className="space-y-6 lg:grid lg:grid-cols-[minmax(0,1fr)_24rem] lg:items-start lg:gap-6 lg:space-y-0">
      <StepViewed step={3} service={service.slug} city={address.city} />
      <div className="min-w-0 space-y-6">
        <DateSlotPicker days={days} date={date} slot={slot} onDate={pickDate} onSlot={pickSlot} slotLabels={slotLabels} t={t} />
      </div>

      {/* Phones: "contents" keeps the summary and the sticky Confirm bar in the page's own flow (the bar stays in view while picking a slot). From lg: a side column that stays in view. */}
      <div className="contents space-y-6 lg:sticky lg:top-24 lg:block">
        <section aria-labelledby="summary-title" className="space-y-3 rounded-(--radius-lg) border border-border bg-surface p-4">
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
          {planOffered ? <PlanVisitChoice plan={plan!} checked={usePlan} onChange={togglePlan} locale={locale} t={t} /> : null}
          <div className="flex items-baseline justify-between border-t border-border pt-3">
            <span className="font-semibold">{feeLabel}</span>
            <span className="text-lg font-bold" data-testid="summary-fee">
              {onPlan ? formatINR(0, locale) : service.fee}
            </span>
          </div>
          {onPlan ? (
            <p className="-mt-2 text-right text-sm font-semibold text-green-700" data-testid="summary-plan">
              {t.planCovered}
            </p>
          ) : null}
          {coupon && tc && !onPlan ? (
            <>
              <div className="flex items-baseline justify-between text-sm text-green-700" data-testid="summary-discount">
                <span>{fmt(tc.discountRow, { code: coupon.code })}</span>
                <span className="font-semibold">−{formatINR(coupon.discountPaise, locale)}</span>
              </div>
              <div className="flex items-baseline justify-between">
                <span className="font-semibold">{tc.visitToPay}</span>
                <span className="text-lg font-bold" data-testid="summary-to-pay">
                  {formatINR(Math.max(0, service.feePaise - coupon.discountPaise), locale)}
                </span>
              </div>
            </>
          ) : null}
          <p className="text-xs text-ink-muted">{onPlan ? t.planFeeNote : t.feeNote}</p>
          {tc && !onPlan ? <CouponField categoryId={service.id} applied={coupon} onChange={setCoupon} locale={locale} t={tc} te={te} /> : null}
          {coupon && tc && !onPlan ? <p className="text-xs text-ink-muted">{tc.recalcNote}</p> : null}
          {carriedNote ? (
            <p className="rounded-md bg-orange-50 p-2 text-sm font-medium text-orange-700" data-testid="carried-fee">
              {carriedNote}
            </p>
          ) : null}
        </section>

        <div className="sticky bottom-20 z-10 space-y-2 bg-bg/95 pt-2 pb-1 md:bottom-4">
          {problem ? (
            <FormMessage tone="error">
              {problem === "needSlot" ? t.needSlot : te[problem]}{" "}
              {problem === "DUPLICATE_REQUEST" ? (
                <Link href={hrefs.bookings} className="font-semibold underline">
                  {t.myBookings}
                </Link>
              ) : problem === "LOCATION_REQUIRED" || problem === "AREA_NOT_SERVICEABLE" ? (
                <Link href={hrefs.stepTwo} className="font-semibold underline">
                  {t.fixAddress}
                </Link>
              ) : null}
            </FormMessage>
          ) : null}
          <Button type="button" variant="cta" block size="lg" onClick={confirm} disabled={pending || offline} aria-busy={pending}>
            {pending ? <Loader2 aria-hidden="true" className="animate-spin" /> : <CalendarCheck aria-hidden="true" />}
            {pending ? t.confirming : t.confirm}
          </Button>
        </div>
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

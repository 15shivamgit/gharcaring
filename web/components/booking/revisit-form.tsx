"use client";

import { useEffect, useId, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useOffline } from "next/offline";
import { Camera, Loader2, X } from "lucide-react";
import type { TimeSlot } from "@/lib/db/schema/enums";
import type { Messages } from "@/lib/i18n/messages";
import { fmt } from "@/lib/i18n/format";
import { REVISIT_NOTE_MAX, REVISIT_NOTE_MIN } from "@/lib/bookings/warranty";
import { MAX_BOOKING_PHOTOS, PICKER_MAX_BYTES } from "@/lib/files/limits";
import { requestRevisitAction } from "@/lib/actions/bookings";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/auth/form-message";
import { DateSlotPicker, firstOpenDate, isSlotOpen, type LabelledDay } from "./date-slot-picker";

type Photo = { id: number; blob: Blob; url: string };
type Problem = "note" | "slot" | "failed" | "photoType" | "photoTooLarge" | "photoFailed" | keyof Messages["errors"];

/**
 * "Request free re-visit" (P8-T13, 06 §12): what is wrong again, a day + slot and up to 3 photos
 * (compressed here like the booking's problem photos). On success the new re-visit booking opens.
 * The service checks everything again (warranty window, one re-visit, open slot).
 */
export function RevisitForm({
  bookingId,
  bookingsHref,
  days,
  slotLabels,
  t,
  tb,
  te,
}: {
  bookingId: string;
  /** `/{locale}/app/bookings`: the new booking opens under it. */
  bookingsHref: string;
  days: LabelledDay[];
  slotLabels: Record<TimeSlot, string>;
  t: Messages["revisit"];
  /** The booking wizard's picker and photo labels. */
  tb: Messages["book"];
  te: Messages["errors"];
}) {
  const router = useRouter();
  const hydrated = useHydrated();
  const offline = useOffline();
  const id = useId();
  const [note, setNote] = useState("");
  const [date, setDate] = useState(() => firstOpenDate(days) ?? days[0]?.date ?? "");
  const [slot, setSlot] = useState<TimeSlot | undefined>(undefined);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [pending, startTransition] = useTransition();
  const sending = useRef(false);
  const nextId = useRef(1);
  const urls = useRef(new Set<string>());

  useEffect(() => {
    const created = urls.current;
    return () => {
      for (const url of created) URL.revokeObjectURL(url);
    };
  }, []);

  async function onPick(event: React.ChangeEvent<HTMLInputElement>) {
    const picked = Array.from(event.target.files ?? []).slice(0, MAX_BOOKING_PHOTOS - photos.length);
    event.target.value = "";
    if (picked.length === 0) return;
    setProblem(null);
    setBusy(true);
    try {
      const { ImageTooLargeError, preparePhoto } = await import("@/lib/files/compress");
      for (const file of picked) {
        if (!file.type.startsWith("image/")) {
          setProblem("photoType");
          continue;
        }
        if (file.size > PICKER_MAX_BYTES) {
          setProblem("photoTooLarge");
          continue;
        }
        try {
          const blob = await preparePhoto(file);
          const url = URL.createObjectURL(blob);
          urls.current.add(url);
          const photo = { id: nextId.current++, blob, url };
          setPhotos((list) => [...list, photo]);
        } catch (e) {
          setProblem(e instanceof ImageTooLargeError ? "photoTooLarge" : "photoFailed");
        }
      }
    } catch {
      setProblem("photoFailed");
    } finally {
      setBusy(false);
    }
  }

  function remove(photo: Photo) {
    URL.revokeObjectURL(photo.url);
    urls.current.delete(photo.url);
    setPhotos((list) => list.filter((p) => p.id !== photo.id));
  }

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (note.trim().length < REVISIT_NOTE_MIN) return setProblem("note");
    if (!slot || !isSlotOpen(days, date, slot)) return setProblem("slot");
    if (sending.current) return;
    sending.current = true;
    setProblem(null);
    const form = new FormData();
    form.set("bookingId", bookingId);
    form.set("issueNote", note);
    form.set("scheduledDate", date);
    form.set("timeSlot", slot);
    for (const p of photos) form.append("photos", p.blob, `photo-${p.id}.webp`);
    startTransition(async () => {
      try {
        const result = await requestRevisitAction(form);
        if (result.ok) {
          router.replace(`${bookingsHref}/${result.id}?revisit=1${result.photosFailed ? "&photos=failed" : ""}`);
          return;
        }
        setProblem(result.code in te ? (result.code as keyof Messages["errors"]) : "failed");
        if (result.code === "REVISIT_EXISTS" || result.code === "REVISIT_WINDOW_CLOSED" || result.code === "REVISIT_NOT_ALLOWED") router.refresh();
      } catch {
        setProblem(navigator.onLine ? "failed" : "network");
      } finally {
        sending.current = false;
      }
    });
  }

  const message = (p: Problem) => {
    if (p === "note" || p === "slot" || p === "failed") return t.errors[p];
    if (p === "photoType") return tb.photoErrors.type;
    if (p === "photoTooLarge") return tb.photoErrors.tooLarge;
    if (p === "photoFailed") return tb.photoErrors.failed;
    return te[p];
  };
  const full = photos.length >= MAX_BOOKING_PHOTOS;

  return (
    // From lg: what's wrong and photos on the left, the day and time on the right; Send below both.
    <form onSubmit={submit} className="space-y-6 lg:grid lg:grid-cols-2 lg:items-start lg:gap-6 lg:space-y-0" noValidate data-testid="revisit-form">
      <div className="space-y-1.5 lg:col-start-1 lg:row-start-1">
        <label htmlFor={`${id}-note`} className="text-sm font-semibold">
          {t.noteLabel}
        </label>
        <textarea
          id={`${id}-note`}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={REVISIT_NOTE_MAX}
          rows={4}
          aria-invalid={problem === "note" ? true : undefined}
          aria-describedby={`${id}-note-help`}
          className="w-full rounded-md border border-border bg-surface p-3 text-base focus:border-navy-700 aria-invalid:border-red-600"
        />
        <div className="flex justify-between gap-3 text-xs text-ink-muted">
          <p id={`${id}-note-help`}>{t.noteHelp}</p>
          <p className="shrink-0 tabular-nums">{fmt(t.counter, { n: note.length, max: REVISIT_NOTE_MAX })}</p>
        </div>
      </div>

      <div className="min-w-0 space-y-5 lg:col-start-2 lg:row-start-1">
        <DateSlotPicker
          days={days}
          date={date}
          slot={slot}
          onDate={(next) => {
            setDate(next);
            setProblem(null);
            if (!isSlotOpen(days, next, slot)) setSlot(undefined);
          }}
          onSlot={(next) => {
            setSlot(next);
            setProblem(null);
          }}
          slotLabels={slotLabels}
          t={tb}
          name="revisitSlot"
        />
      </div>

      <fieldset className="space-y-3 lg:col-span-2 lg:row-start-2">
        <legend className="text-sm font-semibold">{t.photosTitle}</legend>
        <p className="text-sm text-ink-muted">{t.photosHint}</p>
        <ul className="grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-6">
          {photos.map((p, i) => (
            <li key={p.id} className="relative aspect-square overflow-hidden rounded-md border border-border bg-navy-50">
              {/* Local blob preview: next/image can't optimise object URLs. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={p.url} alt={fmt(tb.photoAlt, { n: i + 1 })} className="size-full object-cover" data-testid="revisit-photo" />
              <button
                type="button"
                onClick={() => remove(p)}
                aria-label={fmt(tb.removePhoto, { n: i + 1 })}
                className="absolute top-1 right-1 grid size-8 place-items-center rounded-full bg-ink/75 text-white hover:bg-ink dark:bg-navy-900/75 dark:hover:bg-navy-900"
              >
                <X aria-hidden="true" className="size-4" />
              </button>
            </li>
          ))}
          {!full ? (
            <li>
              <label
                htmlFor={`${id}-photos`}
                className="flex aspect-square cursor-pointer flex-col items-center justify-center gap-1 rounded-md border-2 border-dashed border-navy-100 text-center text-sm font-semibold text-navy-700 hover:border-navy-700 hover:bg-navy-50 has-focus-visible:outline-2 has-focus-visible:outline-navy-700"
              >
                {busy ? <Loader2 aria-hidden="true" className="size-6 animate-spin" /> : <Camera aria-hidden="true" className="size-6" />}
                <span>{busy ? tb.preparingPhoto : tb.addPhoto}</span>
                <input id={`${id}-photos`} type="file" accept="image/*" multiple disabled={busy || !hydrated} onChange={onPick} className="sr-only" />
              </label>
            </li>
          ) : null}
        </ul>
      </fieldset>

      {problem ? (
        <FormMessage tone="error" className="lg:col-span-2">
          {message(problem)}
        </FormMessage>
      ) : null}
      <Button
        type="submit"
        variant="cta"
        size="lg"
        block
        disabled={!hydrated || pending || busy || offline}
        className="lg:col-span-2 lg:w-auto lg:min-w-64 lg:justify-self-start"
        data-testid="revisit-send"
      >
        {pending ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
        {pending ? t.sending : t.send}
      </Button>
    </form>
  );
}

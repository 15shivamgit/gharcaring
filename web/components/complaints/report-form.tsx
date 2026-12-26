"use client";

import { useEffect, useId, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useOffline } from "next/offline";
import { Camera, Loader2, X } from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";
import { fmt } from "@/lib/i18n/format";
import { complaintCategories, type ComplaintCategory } from "@/lib/db/schema/enums";
import { COMPLAINT_TEXT_MAX, COMPLAINT_TEXT_MIN, MAX_COMPLAINT_PHOTOS } from "@/lib/complaints/limits";
import { PICKER_MAX_BYTES } from "@/lib/files/limits";
import { raiseComplaintAction } from "@/lib/actions/complaints";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { cn } from "@/lib/utils/cn";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/auth/form-message";

type Photo = { id: number; blob: Blob; url: string };
type Problem = "category" | "description" | "failed" | "photoType" | "photoTooLarge" | "photoFailed" | keyof Messages["errors"];

/**
 * "Report a problem" (P8-T03, 06 §15): what went wrong, what happened and up to 3 photos
 * (resized and compressed here like the problem photos). Sent once; on success the booking opens
 * with "We've got your complaint". The service checks everything again.
 */
export function ReportForm({
  bookingId,
  doneHref,
  t,
  tb,
  te,
}: {
  bookingId: string;
  doneHref: string;
  t: Messages["complaints"];
  /** The booking wizard's photo labels. */
  tb: Messages["book"];
  te: Messages["errors"];
}) {
  const router = useRouter();
  const hydrated = useHydrated();
  const offline = useOffline();
  const id = useId();
  const [category, setCategory] = useState<ComplaintCategory | null>(null);
  const [description, setDescription] = useState("");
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
    const picked = Array.from(event.target.files ?? []).slice(0, MAX_COMPLAINT_PHOTOS - photos.length);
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
    if (!category) return setProblem("category");
    if (description.trim().length < COMPLAINT_TEXT_MIN) return setProblem("description");
    if (sending.current) return;
    sending.current = true;
    setProblem(null);
    const form = new FormData();
    form.set("bookingId", bookingId);
    form.set("category", category);
    form.set("description", description);
    for (const p of photos) form.append("photos", p.blob, `photo-${p.id}.webp`);
    startTransition(async () => {
      try {
        const result = await raiseComplaintAction(form);
        if (result.ok) {
          router.replace(`${doneHref}?reported=1`);
          return;
        }
        if (result.code === "VALIDATION" && (result.field === "category" || result.field === "description")) setProblem(result.field);
        else setProblem(result.code in te ? (result.code as keyof Messages["errors"]) : "failed");
        if (result.code === "COMPLAINT_EXISTS" || result.code === "COMPLAINT_WINDOW_CLOSED" || result.code === "NOT_ALLOWED") router.refresh();
      } catch {
        setProblem(navigator.onLine ? "failed" : "network");
      } finally {
        sending.current = false;
      }
    });
  }

  const message = (p: Problem) => {
    if (p === "category" || p === "description" || p === "failed") return t.errors[p];
    if (p === "photoType") return tb.photoErrors.type;
    if (p === "photoTooLarge") return tb.photoErrors.tooLarge;
    if (p === "photoFailed") return tb.photoErrors.failed;
    return te[p];
  };
  const full = photos.length >= MAX_COMPLAINT_PHOTOS;

  return (
    // From lg: what went wrong on the left; your words and photos on the right; Send below both.
    <form onSubmit={submit} className="space-y-6 lg:grid lg:grid-cols-2 lg:grid-rows-[auto_1fr] lg:gap-6 lg:space-y-0" noValidate data-testid="report-form">
      <fieldset className="space-y-2 lg:col-start-1 lg:row-span-2 lg:row-start-1" aria-invalid={problem === "category" ? true : undefined}>
        <legend className="text-sm font-semibold">{t.categoryLegend}</legend>
        <div className="space-y-2">
          {complaintCategories.map((c) => (
            <label
              key={c}
              className={cn(
                "flex min-h-12 cursor-pointer items-center gap-3 rounded-[10px] border-2 bg-surface px-3 py-2 has-focus-visible:outline-2 has-focus-visible:outline-navy-700",
                category === c ? "border-navy-700 bg-navy-50" : "border-border",
              )}
            >
              <input
                type="radio"
                name={`${id}-category`}
                value={c}
                checked={category === c}
                onChange={() => {
                  setCategory(c);
                  setProblem(null);
                }}
                className="size-5 shrink-0 accent-navy-700"
              />
              <span className="text-sm text-ink">{t.categories[c]}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="space-y-1.5 lg:col-start-2 lg:row-start-1">
        <label htmlFor={`${id}-description`} className="text-sm font-semibold">
          {t.descriptionLabel}
        </label>
        <textarea
          id={`${id}-description`}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          maxLength={COMPLAINT_TEXT_MAX}
          rows={5}
          aria-invalid={problem === "description" ? true : undefined}
          aria-describedby={`${id}-description-help`}
          className="w-full rounded-md border border-border bg-surface p-3 text-base focus:border-navy-700 aria-invalid:border-red-600"
        />
        <div className="flex justify-between gap-3 text-xs text-ink-muted">
          <p id={`${id}-description-help`}>{t.descriptionHelp}</p>
          <p className="shrink-0 tabular-nums">{fmt(t.counter, { n: description.length, max: COMPLAINT_TEXT_MAX })}</p>
        </div>
      </div>

      <fieldset className="space-y-3 lg:col-start-2 lg:row-start-2">
        <legend className="text-sm font-semibold">{t.photosTitle}</legend>
        <p className="text-sm text-ink-muted">{t.photosHint}</p>
        <ul className="grid grid-cols-3 gap-3 sm:grid-cols-4">
          {photos.map((p, i) => (
            <li key={p.id} className="relative aspect-square overflow-hidden rounded-md border border-border bg-navy-50">
              {/* Local blob preview: next/image can't optimise object URLs. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={p.url} alt={fmt(tb.photoAlt, { n: i + 1 })} className="size-full object-cover" data-testid="complaint-photo" data-bytes={p.blob.size} />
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
        data-testid="report-send"
      >
        {pending ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
        {pending ? t.sending : t.send}
      </Button>
    </form>
  );
}

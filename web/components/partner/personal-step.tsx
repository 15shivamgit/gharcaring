"use client";

import { useEffect, useId, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { Camera, Loader2, Minus, Plus, UserRound } from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";
import { fmt } from "@/lib/i18n/format";
import { ImageTooLargeError, prepareAvatar, preparePhoto } from "@/lib/files/compress";
import { MECHANIC_DOC_MAX_BYTES, PICKER_MAX_BYTES } from "@/lib/files/limits";
import { MECHANIC_LANGUAGES } from "@/lib/validation/mechanic-limits";
import { savePersonalStepAction } from "@/lib/actions/partner-onboarding";
import type { WizardTarget } from "@/lib/mechanics/wizard";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/auth/form-message";
import { cn } from "@/lib/utils/cn";

type Language = (typeof MECHANIC_LANGUAGES)[number];
type Missing = keyof Messages["partner"]["onb"]["missing"];

const input = "h-14 w-full rounded-md border-2 border-border bg-surface px-4 text-lg text-ink focus:border-navy-700";

/**
 * Registration step 1 (P3-T02, FR-M-01): selfie (front camera), name, years of experience,
 * languages. The selfie is compressed twice in the browser — a ≤ 400 KB photo for the ID check
 * and a small square profile photo — and both go up with "Save & continue". Staff registering a
 * mechanic (P3-T14) take the photo with the back camera.
 */
export function PersonalStep({
  target,
  initial,
  t,
  te,
}: {
  target: WizardTarget;
  initial: { fullName: string; experienceYears: number | null; languages: string[]; selfieFileId: string | null; selfieNote: string | null };
  t: Messages["partner"]["onb"];
  te: Messages["errors"];
}) {
  const id = useId();
  const router = useRouter();
  const hydrated = useHydrated();
  const fileRef = useRef<HTMLInputElement>(null);
  const [fullName, setFullName] = useState(initial.fullName);
  const [years, setYears] = useState<number | null>(initial.experienceYears);
  const [languages, setLanguages] = useState<string[]>(initial.languages.length ? initial.languages : ["hi"]); // almost everyone here speaks Hindi
  const [photo, setPhoto] = useState<{ doc: Blob; avatar: Blob; url: string } | null>(null);
  const [photoState, setPhotoState] = useState<"idle" | "preparing" | "type" | "tooLarge">("idle");
  const [tried, setTried] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, startSave] = useTransition();

  useEffect(() => {
    if (!photo) return;
    return () => URL.revokeObjectURL(photo.url);
  }, [photo]);

  const hasSelfie = Boolean(photo) || (Boolean(initial.selfieFileId) && !initial.selfieNote);
  const missing: Missing[] = [];
  if (fullName.trim().length < 2) missing.push("name");
  if (years === null) missing.push("experience");
  if (languages.length === 0) missing.push("languages");
  if (!hasSelfie) missing.push("selfie");
  const bad = (m: Missing) => tried && missing.includes(m);

  async function onPick(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) return setPhotoState("type");
    if (file.size > PICKER_MAX_BYTES) return setPhotoState("tooLarge");
    setPhotoState("preparing");
    try {
      const [doc, avatar] = await Promise.all([preparePhoto(file, MECHANIC_DOC_MAX_BYTES), prepareAvatar(file)]);
      setPhoto({ doc, avatar, url: URL.createObjectURL(doc) });
      setPhotoState("idle");
    } catch (error) {
      setPhotoState(error instanceof ImageTooLargeError ? "tooLarge" : "type");
    }
  }

  function toggle(language: Language) {
    setLanguages((l) => (l.includes(language) ? l.filter((x) => x !== language) : [...l, language]));
  }

  function save() {
    setTried(true);
    setProblem(null);
    if (missing.length) return;
    const form = new FormData();
    if (target.mechanicId) form.set("mechanicId", target.mechanicId);
    form.set("fullName", fullName);
    form.set("experienceYears", String(years));
    for (const l of languages) form.append("languages", l);
    if (photo) {
      const ext = (b: Blob) => (b.type === "image/webp" ? "webp" : "jpg");
      form.set("selfie", photo.doc, `selfie.${ext(photo.doc)}`);
      form.set("avatar", photo.avatar, `avatar.${ext(photo.avatar)}`);
    }
    startSave(async () => {
      try {
        const result = await savePersonalStepAction(form);
        if (!result.ok) return setProblem(result.code in te ? te[result.code as keyof typeof te] : te.generic);
        router.push(`${target.base}/skills`);
      } catch {
        setProblem(navigator.onLine ? te.generic : te.network);
      }
    });
  }

  const shown = photo?.url ?? (initial.selfieFileId ? `/api/files/${initial.selfieFileId}` : null);

  return (
    // Disabled until hydrated: a tap or a picked photo before React is ready would be lost.
    // Wide screens: the photo card with the name under it on the left; experience, languages and
    // Continue on the right, so both columns end at about the same height (no stretched, empty card).
    // Phones: one column in the same order (photo, name, experience, languages, Continue).
    <fieldset disabled={!hydrated} className="min-w-0">
      {/* A grid inside the fieldset (not on it): older browsers ignore grid on <fieldset>. */}
      <div className="space-y-6 lg:grid lg:grid-cols-2 lg:items-start lg:gap-6 lg:space-y-0">
        <div className="min-w-0 space-y-6">
          <section aria-labelledby={`${id}-photo`} className={cn("space-y-3 rounded-(--radius-lg) border-2 bg-surface p-4", bad("selfie") ? "border-red-600" : "border-border")}>
            <h2 id={`${id}-photo`} className="text-lg font-semibold">
              {t.photoTitle}
            </h2>
            <div className="flex items-center gap-4">
              <div className="size-28 shrink-0 overflow-hidden rounded-full border-2 border-border bg-navy-50">
                {shown ? (
                  // eslint-disable-next-line @next/next/no-img-element -- private, no-store file or a local blob preview
                  <img src={shown} alt={t.photoAlt} className="size-full object-cover" data-testid="selfie-preview" />
                ) : (
                  <UserRound aria-hidden="true" className="m-auto mt-6 size-14 text-navy-700/40" />
                )}
              </div>
              <div className="space-y-2">
                <input ref={fileRef} type="file" accept="image/*" capture={target.mechanicId ? "environment" : "user"} className="sr-only" tabIndex={-1} aria-hidden="true" onChange={onPick} data-testid="selfie-input" />
                <Button variant={shown ? "light" : "primary"} onClick={() => fileRef.current?.click()} disabled={photoState === "preparing"} aria-busy={photoState === "preparing"} className="h-12">
                  {photoState === "preparing" ? <Loader2 aria-hidden="true" className="animate-spin" /> : <Camera aria-hidden="true" />}
                  {photoState === "preparing" ? t.preparingPhoto : shown ? t.retakePhoto : t.takePhoto}
                </Button>
              </div>
            </div>
            <p className="text-sm text-ink-muted">{t.photoHelp}</p>
            {initial.selfieNote && !photo ? <FormMessage tone="error">{fmt(t.photoRejected, { note: initial.selfieNote })}</FormMessage> : null}
            {photoState === "type" || photoState === "tooLarge" ? <FormMessage tone="error">{t.photoErrors[photoState]}</FormMessage> : null}
          </section>

          <label className="block space-y-2">
            <span className="text-lg font-semibold">{t.name}</span>
            <input value={fullName} onChange={(e) => setFullName(e.target.value)} maxLength={120} autoComplete="name" className={cn(input, bad("name") && "border-red-600")} aria-invalid={bad("name") || undefined} />
          </label>
        </div>

        <div className="min-w-0 space-y-6">
          <fieldset className="space-y-2">
            <legend className="text-lg font-semibold">{t.experience}</legend>
            <div className="flex items-center gap-3">
              <Button variant="outline" size="icon" className="size-14" aria-label={t.fewerYears} onClick={() => setYears((y) => Math.max(0, (y ?? 1) - 1))}>
                <Minus aria-hidden="true" />
              </Button>
              <output aria-live="polite" className={cn("min-w-28 rounded-md border-2 px-4 py-3 text-center text-xl font-bold tabular-nums", bad("experience") ? "border-red-600" : "border-border")} data-testid="experience-value">
                {years === null ? "—" : fmt(t.years, { n: years })}
              </output>
              <Button variant="outline" size="icon" className="size-14" aria-label={t.moreYears} onClick={() => setYears((y) => Math.min(60, (y ?? -1) + 1))}>
                <Plus aria-hidden="true" />
              </Button>
            </div>
          </fieldset>

          <fieldset className="space-y-2">
            <legend className="text-lg font-semibold">{t.languages}</legend>
            <div className={cn("flex flex-wrap gap-2 rounded-md", bad("languages") && "outline-2 outline-offset-4 outline-red-600")}>
              {MECHANIC_LANGUAGES.map((l) => {
                const on = languages.includes(l);
                return (
                  <button
                    key={l}
                    type="button"
                    aria-pressed={on}
                    onClick={() => toggle(l)}
                    className={cn("min-h-12 rounded-full border-2 px-5 text-base font-semibold", on ? "border-navy-700 bg-navy-700 text-on-strong" : "border-border bg-surface text-ink hover:bg-navy-50")}
                  >
                    {t.languageNames[l]}
                  </button>
                );
              })}
            </div>
          </fieldset>

          <div data-own-bottom-bar className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-border bg-surface p-4 md:static md:border-0 md:bg-transparent md:p-0">
            <div className="mx-auto max-w-xl space-y-2 md:mx-0 md:max-w-md lg:max-w-none">
              {tried && missing.length ? (
                <FormMessage tone="error">
                  {t.missingTitle} {missing.map((m) => t.missing[m]).join(", ")}
                </FormMessage>
              ) : null}
              {problem ? <FormMessage tone="error">{problem}</FormMessage> : null}
              <Button variant="cta" block className="h-14 text-lg" onClick={save} disabled={saving} aria-busy={saving}>
                {saving ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
                {saving ? t.saving : t.continue}
              </Button>
            </div>
          </div>
        </div>
      </div>
    </fieldset>
  );
}

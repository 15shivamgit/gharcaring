"use client";

import { useEffect, useId, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { AlertTriangle, Camera, CheckCircle2, ExternalLink, IdCard, ImageUp, Loader2, Trash2 } from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";
import { fmt } from "@/lib/i18n/format";
import { idKinds, type DocumentStatus, type IdKind } from "@/lib/db/schema/enums";
import { ImageTooLargeError, preparePhoto } from "@/lib/files/compress";
import { MECHANIC_DOC_MAX_BYTES, PICKER_MAX_BYTES } from "@/lib/files/limits";
import { requiredDocuments } from "@/lib/mechanics/application";
import { removeCertificateAction, saveIdKindAction, uploadDocumentAction } from "@/lib/actions/partner-onboarding";
import type { WizardTarget } from "@/lib/mechanics/wizard";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/auth/form-message";
import { cn } from "@/lib/utils/cn";

type Slot = "id_front" | "id_back" | "certificate";
type Doc = { fileId: string; status: DocumentStatus; note: string | null };
type SlotState = { state: "idle" } | { state: "uploading" } | { state: "failed"; message: string };
type Missing = keyof Messages["partner"]["onb"]["missing"];

const UIDAI_URL = "https://myaadhaar.uidai.gov.in/";

function without<T>(record: Partial<Record<Slot, T>>, slots: Slot[]): Partial<Record<Slot, T>> {
  const copy = { ...record };
  for (const s of slots) delete copy[s];
  return copy;
}

/**
 * Registration step 3 (P3-T03, FR-M-02, ADR-017): which government ID, then its photos — camera
 * (`capture="environment"`) or gallery — each compressed in the browser and uploaded at once,
 * with its own status. Never asks for an ID number. Switching to another ID kind removes the
 * photos of the old one (after a confirm), as the service does.
 */
export function DocumentsStep({
  target,
  initial,
  t,
  te,
}: {
  target: WizardTarget;
  initial: { idKind: IdKind | null; docs: Partial<Record<Slot, Doc>> };
  t: Messages["partner"]["onb"];
  te: Messages["errors"];
}) {
  const id = useId();
  const router = useRouter();
  const hydrated = useHydrated();
  const [idKind, setIdKind] = useState<IdKind | null>(initial.idKind);
  const [docs, setDocs] = useState<Partial<Record<Slot, Doc>>>(initial.docs);
  const [previews, setPreviews] = useState<Partial<Record<Slot, Blob>>>({}); // just-uploaded photos, shown without a round trip
  const [slots, setSlots] = useState<Partial<Record<Slot, SlotState>>>({});
  const [askKind, setAskKind] = useState<IdKind | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [tried, setTried] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [savingKind, startKind] = useTransition();
  const [, startNav] = useTransition();
  const askRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (askKind) askRef.current?.querySelector("button")?.focus();
  }, [askKind]);

  const required = idKind ? requiredDocuments(idKind) : [];
  const has = (slot: Slot) => Boolean(docs[slot]) && docs[slot]!.status !== "rejected";
  const missing: Missing[] = [];
  if (!idKind) missing.push("idKind");
  if (idKind && !has("id_front")) missing.push("id_front");
  if (required.includes("id_back") && !has("id_back")) missing.push("id_back");
  const uploading = Object.values(slots).some((s) => s?.state === "uploading");
  const kindName = idKind ? t.idKinds[idKind] : "";

  const errorText = (code: string) =>
    code === "FILE_TOO_LARGE" ? t.photoErrors.tooLarge : code === "FILE_TYPE_NOT_ALLOWED" ? t.photoErrors.type : code in te ? te[code as keyof typeof te] : t.docStatus.failed;

  function choose(kind: IdKind) {
    if (kind === idKind) return;
    if (idKind && (docs.id_front || docs.id_back)) return setAskKind(kind);
    applyKind(kind);
  }

  /** Optimistic: the choice shows at once and is put back if saving fails. */
  function applyKind(kind: IdKind) {
    const before = { idKind, docs, previews };
    const hadPhotos = Boolean(idKind && (docs.id_front || docs.id_back));
    setAskKind(null);
    setProblem(null);
    setIdKind(kind);
    if (hadPhotos) {
      setDocs((d) => without(d, ["id_front", "id_back"]));
      setPreviews((p) => without(p, ["id_front", "id_back"]));
      setNotice(fmt(t.docStatus.removed, { kind: t.idKinds[kind] }));
    } else setNotice(null);
    const undo = (message: string) => {
      setIdKind(before.idKind);
      setDocs(before.docs);
      setPreviews(before.previews);
      setNotice(null);
      setProblem(message);
    };
    startKind(async () => {
      try {
        const result = await saveIdKindAction(kind, target.mechanicId);
        if (!result.ok) undo(errorText(result.code));
      } catch {
        undo(navigator.onLine ? te.generic : te.network);
      }
    });
  }

  async function upload(slot: Slot, file: File) {
    const fail = (message: string) => setSlots((s) => ({ ...s, [slot]: { state: "failed", message } }));
    if (!file.type.startsWith("image/")) return fail(t.photoErrors.type);
    if (file.size > PICKER_MAX_BYTES) return fail(t.photoErrors.tooLarge);
    setNotice(null);
    setSlots((s) => ({ ...s, [slot]: { state: "uploading" } }));
    let blob: Blob;
    try {
      blob = await preparePhoto(file, MECHANIC_DOC_MAX_BYTES);
    } catch (error) {
      return fail(error instanceof ImageTooLargeError ? t.photoErrors.tooLarge : t.photoErrors.type);
    }
    const form = new FormData();
    form.set("docType", slot);
    if (target.mechanicId) form.set("mechanicId", target.mechanicId);
    form.set("file", blob, `${slot}.${blob.type === "image/webp" ? "webp" : "jpg"}`);
    try {
      const result = await uploadDocumentAction(form);
      if (!result.ok) return fail(errorText(result.code));
      setDocs((d) => ({ ...d, [slot]: { fileId: result.fileId, status: "pending", note: null } }));
      setPreviews((p) => ({ ...p, [slot]: blob }));
      setSlots((s) => ({ ...s, [slot]: { state: "idle" } }));
    } catch {
      fail(navigator.onLine ? t.docStatus.failed : te.network);
    }
  }

  async function removeCertificate() {
    setSlots((s) => ({ ...s, certificate: { state: "uploading" } }));
    try {
      const result = await removeCertificateAction(target.mechanicId);
      if (!result.ok) return setSlots((s) => ({ ...s, certificate: { state: "failed", message: errorText(result.code) } }));
      setDocs((d) => without(d, ["certificate"]));
      setPreviews((p) => without(p, ["certificate"]));
      setSlots((s) => ({ ...s, certificate: { state: "idle" } }));
    } catch {
      setSlots((s) => ({ ...s, certificate: { state: "failed", message: navigator.onLine ? te.generic : te.network } }));
    }
  }

  function next() {
    setTried(true);
    if (missing.length || uploading) return;
    startNav(() => router.push(`${target.base}/payout`));
  }

  const slotProps = (slot: Slot) => ({
    slot,
    doc: docs[slot],
    preview: previews[slot],
    state: slots[slot] ?? { state: "idle" as const },
    missing: tried && missing.includes(slot as Missing),
    onPick: (file: File) => upload(slot, file),
    t,
  });

  return (
    // Disabled until hydrated: a tap or a picked photo before React is ready would be lost.
    // Wide screens: the ID kind (and its warnings) on the left, the photos on the right, Continue under the photos (column width).
    <fieldset disabled={!hydrated} className="min-w-0">
      {/* A grid inside the fieldset (not on it): older browsers ignore grid on <fieldset>. */}
      <div className="space-y-6 lg:grid lg:grid-cols-2 lg:items-start lg:gap-6 lg:space-y-0">
        <div className="space-y-6">
          <fieldset className="space-y-3">
            <legend className="text-lg font-semibold">{t.idKindTitle}</legend>
            <p className="text-sm text-ink-muted">{t.idKindHelp}</p>
            <div className={cn("grid grid-cols-2 gap-3", tried && missing.includes("idKind") && "rounded-md outline-2 outline-offset-4 outline-red-600")}>
              {idKinds.map((kind) => {
                const on = idKind === kind;
                return (
                  <label
                    key={kind}
                    className={cn(
                      "flex min-h-20 cursor-pointer items-start gap-3 rounded-(--radius-lg) border-2 p-3",
                      on ? "border-navy-700 bg-navy-50" : "border-border bg-surface hover:border-navy-700",
                    )}
                  >
                    <input type="radio" name={`${id}-kind`} value={kind} checked={on} onChange={() => choose(kind)} disabled={savingKind} className="mt-1 size-5 shrink-0 accent-navy-700" />
                    <span className="min-w-0">
                      <span className="block text-base font-semibold">{t.idKinds[kind]}</span>
                      <span className="block text-sm text-ink-muted">{t.idKindHints[kind]}</span>
                    </span>
                  </label>
                );
              })}
            </div>

            {askKind ? (
              <div ref={askRef} role="group" aria-labelledby={`${id}-ask`} className="space-y-3 rounded-(--radius-lg) border-2 border-amber-800 bg-amber-100 p-4">
                <p id={`${id}-ask`} className="font-semibold text-amber-800">
                  {fmt(t.switchIdTitle, { kind: t.idKinds[askKind] })} {t.switchIdBody}
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button variant="primary" onClick={() => applyKind(askKind)}>
                    {t.switchIdConfirm}
                  </Button>
                  <Button variant="outline" onClick={() => setAskKind(null)}>
                    {t.switchIdCancel}
                  </Button>
                </div>
              </div>
            ) : null}
            {savingKind ? (
              <p className="flex items-center gap-2 text-sm text-ink-muted" role="status">
                <Loader2 aria-hidden="true" className="size-4 animate-spin" />
                {t.saving}
              </p>
            ) : null}
          </fieldset>

          {idKind === "masked_aadhaar" ? (
            <div className="space-y-3">
              <p className="flex gap-2 rounded-md border-2 border-amber-800 bg-amber-100 p-3 text-sm font-semibold text-amber-800" data-testid="aadhaar-warning">
                <AlertTriangle aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
                {t.aadhaarWarning}
              </p>
              <details className="rounded-md border-2 border-border bg-surface p-3">
                <summary className="min-h-8 cursor-pointer font-semibold text-navy-700">{t.maskedHelpTitle}</summary>
                <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm">
                  <li>{t.maskedHelp1}</li>
                  <li>{t.maskedHelp2}</li>
                  <li>{t.maskedHelp3}</li>
                  <li>{t.maskedHelp4}</li>
                </ol>
                <a href={UIDAI_URL} target="_blank" rel="noopener noreferrer" className="mt-3 inline-flex min-h-11 items-center gap-1 font-semibold text-navy-700 underline">
                  {t.maskedHelpLink}
                  <ExternalLink aria-hidden="true" className="size-4" />
                </a>
              </details>
            </div>
          ) : null}

          {notice ? <FormMessage tone="error">{notice}</FormMessage> : null}
        </div>

        <div className="space-y-6">
          {idKind ? (
            <div className="space-y-4">
              <p className="text-sm text-ink-muted">{t.docHelp}</p>
              <DocumentSlot {...slotProps("id_front")} title={fmt(t.docFront, { kind: kindName })} />
              {required.includes("id_back") ? <DocumentSlot {...slotProps("id_back")} title={fmt(t.docBack, { kind: kindName })} /> : null}
            </div>
          ) : (
            <p className="rounded-md border-2 border-dashed border-border p-4 text-center text-ink-muted">{t.chooseIdFirst}</p>
          )}

          <DocumentSlot {...slotProps("certificate")} title={t.certificateTitle} help={t.certificateHelp} onRemove={removeCertificate} />
        </div>

        <div data-own-bottom-bar className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-border bg-surface p-4 md:static md:border-0 md:bg-transparent md:p-0 lg:col-start-2">
          <div className="mx-auto max-w-xl space-y-2 md:mx-0 md:max-w-md lg:max-w-none">
            {tried && missing.length ? (
              <FormMessage tone="error">
                {t.missingTitle} {missing.map((m) => t.missing[m]).join(", ")}
              </FormMessage>
            ) : null}
            {problem ? <FormMessage tone="error">{problem}</FormMessage> : null}
            <Button variant="cta" block className="h-14 text-lg" onClick={next} disabled={uploading || savingKind}>
              {t.continue}
            </Button>
          </div>
        </div>
      </div>
    </fieldset>
  );
}

function DocumentSlot({
  slot,
  title,
  help,
  doc,
  preview,
  state,
  missing,
  onPick,
  onRemove,
  t,
}: {
  slot: Slot;
  title: string;
  help?: string;
  doc: Doc | undefined;
  preview: Blob | undefined;
  state: SlotState;
  missing: boolean;
  onPick: (file: File) => void;
  onRemove?: () => void;
  t: Messages["partner"]["onb"];
}) {
  const id = useId();
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const busy = state.state === "uploading";
  const local = useMemo(() => (preview ? URL.createObjectURL(preview) : null), [preview]);
  useEffect(() => () => (local ? URL.revokeObjectURL(local) : undefined), [local]);
  const src = local ?? (doc ? `/api/files/${doc.fileId}` : null);
  const rejected = doc?.status === "rejected";

  function picked(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file) onPick(file);
  }

  let status: React.ReactNode;
  if (busy) {
    status = (
      <>
        <Loader2 aria-hidden="true" className="size-4 animate-spin" />
        {t.docStatus.uploading}
      </>
    );
  } else if (state.state === "failed") {
    status = <span className="text-red-600">{state.message}</span>;
  } else if (rejected) {
    status = <span className="text-red-600">{fmt(t.photoRejected, { note: doc?.note ?? "" })}</span>;
  } else if (doc) {
    status = (
      <span className="flex items-center gap-1 text-green-700">
        <CheckCircle2 aria-hidden="true" className="size-4" />
        {t.docStatus.saved}
      </span>
    );
  } else {
    status = t.docStatus.none;
  }

  return (
    <section
      aria-labelledby={`${id}-title`}
      className={cn("space-y-3 rounded-(--radius-lg) border-2 bg-surface p-4", missing || rejected ? "border-red-600" : "border-border")}
      data-testid={`doc-${slot}`}
    >
      <div className="flex items-start gap-4">
        <div className="grid h-24 w-32 shrink-0 place-items-center overflow-hidden rounded-[10px] border-2 border-border bg-navy-50">
          {src ? (
            // eslint-disable-next-line @next/next/no-img-element -- private, no-store file or a local blob preview
            <img src={src} alt={title} className="size-full object-cover" data-testid={`doc-${slot}-preview`} />
          ) : (
            <IdCard aria-hidden="true" className="size-10 text-navy-700/40" />
          )}
        </div>
        <div className="min-w-0 space-y-1">
          <h2 id={`${id}-title`} className="text-base font-semibold">
            {title}
          </h2>
          {help ? <p className="text-sm text-ink-muted">{help}</p> : null}
          <p aria-live="polite" className="flex items-center gap-1 text-sm font-medium text-ink-muted" data-testid={`doc-${slot}-status`}>
            {status}
          </p>
        </div>
      </div>
      <input ref={camera} type="file" accept="image/*" capture="environment" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={picked} data-testid={`doc-${slot}-camera`} />
      <input ref={gallery} type="file" accept="image/*" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={picked} data-testid={`doc-${slot}-gallery`} />
      <div className="flex flex-wrap gap-2">
        <Button variant={src ? "light" : "primary"} onClick={() => camera.current?.click()} disabled={busy} aria-label={`${src ? t.retakePhoto : t.takeDocPhoto}: ${title}`}>
          <Camera aria-hidden="true" />
          {src ? t.retakePhoto : t.takeDocPhoto}
        </Button>
        <Button variant="outline" onClick={() => gallery.current?.click()} disabled={busy} aria-label={`${t.fromGallery}: ${title}`}>
          <ImageUp aria-hidden="true" />
          {t.fromGallery}
        </Button>
        {onRemove && doc ? (
          <Button variant="ghost" onClick={onRemove} disabled={busy} aria-label={`${t.removeDoc}: ${title}`}>
            <Trash2 aria-hidden="true" />
            {t.removeDoc}
          </Button>
        ) : null}
      </div>
    </section>
  );
}

"use client";

import { useRef, useState } from "react";
import { ImagePlus, Loader2, Pencil, Trash2 } from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";
import { fmt } from "@/lib/i18n/format";
import { MEDIA_MAX_BYTES } from "@/lib/files/limits";
import { deleteMediaAction, updateMediaAction, uploadMediaAction } from "@/lib/actions/admin-cms";
import { errorText, useRunner } from "@/components/admin/kit/use-runner";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { FormMessage } from "@/components/auth/form-message";

/*
 * Website → Media library (AC-T09, 09 §7.1): upload (prepared in the browser: 1600 px, WebP/JPEG
 * ≤ 300 KB), the images with their size and where they are used, name and alt texts in both
 * languages, and delete for images nothing uses. Every change refreshes the server list.
 */

type Use = { kind: "block" | "page" | "setting" | "testimonial" | "slide" | "popup"; name: string; live: boolean };
export type MediaCard = { id: string; name: string; width: number; height: number; sizeBytes: number; altEn: string; altHi: string; uses: Use[] };
type T = Messages["admin"]["media"];
type Te = Messages["errors"];

export function MediaUpload({ t, te }: { t: T; te: Te }) {
  const hydrated = useHydrated();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "error" | "success"; text: string } | null>(null);

  async function upload(file: File) {
    setBusy(true);
    setMessage(null);
    try {
      const { ImageTooLargeError, preparePhoto } = await import("@/lib/files/compress");
      let blob: Blob;
      try {
        blob = await preparePhoto(file, MEDIA_MAX_BYTES);
      } catch (error) {
        setMessage({ tone: "error", text: error instanceof ImageTooLargeError ? te.FILE_TOO_LARGE : te.FILE_TYPE_NOT_ALLOWED });
        return;
      }
      const form = new FormData();
      form.set("file", blob);
      form.set("name", file.name);
      const result = await uploadMediaAction(form);
      setMessage(result.ok ? { tone: "success", text: t.uploaded } : { tone: "error", text: errorText(result.code, te) });
    } catch {
      setMessage({ tone: "error", text: navigator.onLine ? te.generic : te.network });
    } finally {
      setBusy(false);
      input.current!.value = ""; // the same photo can be picked again
    }
  }

  return (
    <div className="space-y-2">
      <input
        ref={input}
        type="file"
        accept="image/*"
        className="sr-only"
        aria-label={t.upload}
        disabled={!hydrated || busy}
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void upload(file);
        }}
      />
      <Button size="sm" disabled={!hydrated || busy} onClick={() => input.current?.click()}>
        {busy ? <Loader2 aria-hidden="true" className="animate-spin" /> : <ImagePlus aria-hidden="true" />}
        {busy ? t.uploading : t.upload}
      </Button>
      {message ? <FormMessage tone={message.tone}>{message.text}</FormMessage> : null}
    </div>
  );
}

export function MediaGrid({ items, t, te }: { items: MediaCard[]; t: T; te: Te }) {
  return (
    <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3" data-testid="media-grid">
      {items.map((item) => (
        <MediaItem key={item.id} item={item} t={t} te={te} />
      ))}
    </ul>
  );
}

function MediaItem({ item, t, te }: { item: MediaCard; t: T; te: Te }) {
  const hydrated = useHydrated();
  const { pending, error, setError, run } = useRunner(te);
  const [open, setOpen] = useState<"edit" | "delete" | null>(null);
  const [saved, setSaved] = useState(false);
  const show = (which: "edit" | "delete") => {
    setError(null);
    setSaved(false);
    setOpen(which);
  };
  const inUse = item.uses.length > 0;

  return (
    <li className="overflow-hidden rounded-(--radius-lg) border border-border bg-surface" data-media={item.id}>
      {/* eslint-disable-next-line @next/next/no-img-element -- already sized and compressed; served by /api/files */}
      <img src={`/api/files/${item.id}`} alt={item.altEn} width={item.width} height={item.height} loading="lazy" className="aspect-video w-full bg-navy-50 object-contain" />
      <div className="space-y-2 p-3">
        <div>
          <p className="truncate text-sm font-semibold">{item.name}</p>
          <p className="text-xs text-ink-muted">{fmt(t.size, { width: item.width, height: item.height, kb: Math.max(1, Math.round(item.sizeBytes / 1000)) })}</p>
          {item.altEn ? null : <p className="text-xs font-semibold text-amber-800">{t.missingAlt}</p>}
        </div>
        <div className="text-xs">
          <p className="font-semibold text-ink-muted">{t.usedIn}</p>
          {inUse ? (
            <ul className="space-y-0.5" data-testid="media-uses">
              {item.uses.map((use) => (
                <li key={`${use.kind}:${use.name}`}>
                  {t.kinds[use.kind]}: {use.name} <span className="text-ink-muted">({use.live ? t.live : t.draftOnly})</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-ink-muted">{t.notUsed}</p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" disabled={!hydrated} aria-label={`${t.edit}: ${item.name}`} onClick={() => show("edit")}>
            <Pencil aria-hidden="true" />
            {t.edit}
          </Button>
          <Button variant="ghost" size="sm" disabled={!hydrated || inUse} aria-label={`${t.delete}: ${item.name}`} onClick={() => show("delete")} className="text-red-600">
            <Trash2 aria-hidden="true" />
            {t.delete}
          </Button>
        </div>
        {inUse ? <p className="text-xs text-ink-muted">{t.inUse}</p> : null}
      </div>

      <Sheet open={open === "edit"} onClose={() => setOpen((o) => (o === "edit" ? null : o))} title={t.editTitle} closeLabel={t.close}>
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            const input = { name: String(data.get("name")), altEn: String(data.get("altEn")), altHi: String(data.get("altHi")) };
            run(
              () => updateMediaAction(item.id, input),
              () => setSaved(true),
            );
          }}
        >
          <Field label={t.name} name="name" defaultValue={item.name} maxLength={120} required />
          <Field label={t.altEn} name="altEn" defaultValue={item.altEn} maxLength={200} hint={t.altHint} />
          <Field label={t.altHi} name="altHi" defaultValue={item.altHi} maxLength={200} />
          {error ? <FormMessage tone="error">{error}</FormMessage> : null}
          {saved ? <FormMessage tone="success">{t.saved}</FormMessage> : null}
          <Button type="submit" block disabled={pending}>
            {pending ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
            {t.save}
          </Button>
        </form>
      </Sheet>

      <Sheet open={open === "delete"} onClose={() => setOpen((o) => (o === "delete" ? null : o))} title={t.deleteTitle} closeLabel={t.close}>
        <p className="text-sm font-semibold">{item.name}</p>
        <p className="text-sm">{t.deleteBody}</p>
        {error ? <FormMessage tone="error">{error}</FormMessage> : null}
        <div className="flex flex-col gap-2">
          <Button block variant="danger" disabled={pending} onClick={() => run(() => deleteMediaAction(item.id), () => setOpen(null))}>
            {pending ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
            {t.confirmDelete}
          </Button>
          <Button block variant="ghost" onClick={() => setOpen(null)}>
            {t.keep}
          </Button>
        </div>
      </Sheet>
    </li>
  );
}

function Field({ label, name, defaultValue, maxLength, hint, required = false }: { label: string; name: string; defaultValue: string; maxLength: number; hint?: string; required?: boolean }) {
  return (
    <label className="block space-y-1 text-sm">
      <span className="font-semibold">{label}</span>
      <input
        name={name}
        defaultValue={defaultValue}
        maxLength={maxLength}
        required={required}
        className="w-full rounded-[10px] border border-border bg-surface px-3 py-2 text-sm text-ink focus:border-navy-700 focus:outline-none"
      />
      {hint ? <span className="block text-xs text-ink-muted">{hint}</span> : null}
    </label>
  );
}

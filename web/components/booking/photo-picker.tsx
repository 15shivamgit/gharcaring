"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Camera, Loader2, X } from "lucide-react";
import { fmt } from "@/lib/i18n/format";
import type { Messages } from "@/lib/i18n/messages";
import { MAX_BOOKING_PHOTOS, PICKER_MAX_BYTES } from "@/lib/files/limits";
import { addPhoto, listPhotos, removePhoto, type StoredPhoto } from "@/lib/booking/photo-store";
import { FormMessage } from "@/components/auth/form-message";

type Shown = StoredPhoto & { url: string };
type Error = keyof Messages["book"]["photoErrors"];

/**
 * Up to 3 problem photos (FR-C-07). Each is resized + compressed in the browser (WebP ≤ 400 KB)
 * and kept in IndexedDB until the booking is created. The compressor loads only when needed.
 */
export function PhotoPicker({ service, t, onCountChange }: { service: string; t: Messages["book"]; onCountChange?: (n: number) => void }) {
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [photos, setPhotos] = useState<Shown[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const urls = useRef(new Set<string>());

  const show = (p: StoredPhoto): Shown => {
    const url = URL.createObjectURL(p.blob);
    urls.current.add(url);
    return { ...p, url };
  };

  useEffect(() => {
    let alive = true;
    const created = urls.current;
    listPhotos(service)
      .then((list) => {
        if (alive) setPhotos(list.slice(0, MAX_BOOKING_PHOTOS).map(show));
      })
      .catch(() => {});
    return () => {
      alive = false;
      for (const url of created) URL.revokeObjectURL(url);
      created.clear();
    };
  }, [service]);

  useEffect(() => onCountChange?.(photos.length), [photos.length, onCountChange]);

  async function onPick(event: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []).slice(0, MAX_BOOKING_PHOTOS - photos.length);
    event.target.value = "";
    if (files.length === 0) return;
    setError(null);
    setBusy(true);
    try {
      const { ImageTooLargeError, preparePhoto } = await import("@/lib/files/compress");
      for (const file of files) {
        if (!file.type.startsWith("image/")) {
          setError("type");
          continue;
        }
        if (file.size > PICKER_MAX_BYTES) {
          setError("tooLarge");
          continue;
        }
        try {
          const blob = await preparePhoto(file);
          const stored = await addPhoto(service, blob);
          setPhotos((list) => [...list, show(stored)]);
        } catch (e) {
          setError(e instanceof ImageTooLargeError ? "tooLarge" : "failed");
        }
      }
    } catch {
      setError("failed");
    } finally {
      setBusy(false);
    }
  }

  async function remove(photo: Shown) {
    await removePhoto(photo.id).catch(() => {});
    URL.revokeObjectURL(photo.url);
    urls.current.delete(photo.url);
    setPhotos((list) => list.filter((p) => p.id !== photo.id));
  }

  const full = photos.length >= MAX_BOOKING_PHOTOS;

  return (
    <fieldset className="space-y-3">
      <legend className="text-lg font-semibold">{t.photosTitle}</legend>
      <p className="text-sm text-ink-muted">{t.photosHint}</p>
      <ul className="grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-6">
        {photos.map((p, i) => (
          <li key={p.id} className="relative aspect-square overflow-hidden rounded-md border border-border bg-navy-50">
            {/* Local blob preview: next/image can't optimise object URLs. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={p.url}
              alt={fmt(t.photoAlt, { n: i + 1 })}
              className="size-full object-cover"
              data-testid="problem-photo"
              data-bytes={p.blob.size}
              data-type={p.blob.type}
            />
            <button
              type="button"
              onClick={() => remove(p)}
              aria-label={fmt(t.removePhoto, { n: i + 1 })}
              className="absolute top-1 right-1 grid size-8 place-items-center rounded-full bg-ink/75 text-white hover:bg-ink dark:bg-navy-900/75 dark:hover:bg-navy-900"
            >
              <X aria-hidden="true" className="size-4" />
            </button>
          </li>
        ))}
        {!full ? (
          <li>
            <label
              htmlFor={id}
              className="flex aspect-square cursor-pointer flex-col items-center justify-center gap-1 rounded-md border-2 border-dashed border-navy-100 text-center text-sm font-semibold text-navy-700 hover:border-navy-700 hover:bg-navy-50 has-focus-visible:outline-2 has-focus-visible:outline-navy-700"
            >
              {busy ? <Loader2 aria-hidden="true" className="size-6 animate-spin" /> : <Camera aria-hidden="true" className="size-6" />}
              <span>{busy ? t.preparingPhoto : t.addPhoto}</span>
              <input
                ref={inputRef}
                id={id}
                type="file"
                accept="image/*"
                multiple
                disabled={busy}
                onChange={onPick}
                className="sr-only"
              />
            </label>
          </li>
        ) : null}
      </ul>
      {error ? <FormMessage tone="error">{t.photoErrors[error]}</FormMessage> : null}
    </fieldset>
  );
}

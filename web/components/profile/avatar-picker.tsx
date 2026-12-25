"use client";

import { useEffect, useId, useRef, useState, useTransition } from "react";
import Image from "next/image";
import { Camera } from "lucide-react";
import { uploadAvatarAction } from "@/lib/actions/profile";
import { ImageTooLargeError, prepareAvatar } from "@/lib/files/compress";
import { PICKER_MAX_BYTES } from "@/lib/files/limits";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/auth/form-message";
import type { Messages } from "@/lib/i18n/messages";

type Strings = Messages["profile"];
type Status =
  | { kind: "idle" }
  | { kind: "preparing" }
  | { kind: "saved" }
  | { kind: "error"; message: keyof Strings["photoErrors"] };

/**
 * Profile photo (P1-T06, FR-A-04): pick → centre-crop + compress in the browser → preview →
 * save. Only the small result is uploaded; the server re-checks type and size. The photo itself
 * is the button (a camera badge on its corner); Save / Cancel and the note show under it while a
 * new photo waits to be saved.
 */
export function AvatarPicker({ src, name, t }: { src: string | null; name: string; t: Strings }) {
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<{ blob: Blob; url: string } | null>(null);
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const [uploading, startUpload] = useTransition();

  // Free the preview's object URL when it is replaced or the component unmounts.
  useEffect(() => {
    if (!preview) return;
    return () => URL.revokeObjectURL(preview.url);
  }, [preview]);

  async function onPick(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = ""; // picking the same file again should still fire
    if (!file) return;
    if (!file.type.startsWith("image/")) return setStatus({ kind: "error", message: "type" });
    if (file.size > PICKER_MAX_BYTES) return setStatus({ kind: "error", message: "tooLarge" });

    setStatus({ kind: "preparing" });
    try {
      const blob = await prepareAvatar(file);
      setPreview({ blob, url: URL.createObjectURL(blob) });
      setStatus({ kind: "idle" });
    } catch (error) {
      setStatus({ kind: "error", message: error instanceof ImageTooLargeError ? "tooLarge" : "type" });
    }
  }

  function save() {
    if (!preview) return;
    const form = new FormData();
    form.set("avatar", preview.blob, preview.blob.type === "image/webp" ? "avatar.webp" : "avatar.jpg");
    startUpload(async () => {
      const result = await uploadAvatarAction(form);
      if (result.ok) {
        setPreview(null);
        setStatus({ kind: "saved" });
      } else {
        setStatus({ kind: "error", message: result.error });
      }
    });
  }

  const shown = preview?.url ?? src;
  const busy = status.kind === "preparing" || uploading;

  return (
    <div className="flex flex-col items-center gap-3 text-center">
      <div className="relative">
        <div className="size-24 overflow-hidden rounded-full bg-navy-100 ring-4 ring-surface">
          {shown ? (
            <Image
              src={shown}
              alt={preview ? t.preview : t.photoAlt}
              width={96}
              height={96}
              unoptimized
              className="size-full object-cover"
            />
          ) : (
            <span aria-hidden="true" className="grid size-full place-items-center font-heading text-3xl font-bold text-navy-700">
              {initials(name)}
            </span>
          )}
        </div>
        {preview ? null : (
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={busy}
            aria-busy={busy}
            className="absolute -right-1 -bottom-1 grid size-11 place-items-center rounded-full border-2 border-surface bg-orange-500 text-on-accent shadow-(--shadow-card) hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy-700 disabled:opacity-60"
            data-testid="avatar-button"
          >
            <Camera aria-hidden="true" className="size-5" />
            <span className="sr-only">{src ? t.changePhoto : t.addPhoto}</span>
          </button>
        )}
      </div>

      <input
        ref={inputRef}
        id={`${id}-file`}
        type="file"
        accept="image/*"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={onPick}
      />

      {preview ? (
        <div className="space-y-2">
          <div className="flex flex-wrap justify-center gap-2">
            <Button variant="cta" size="sm" onClick={save} disabled={uploading} aria-busy={uploading}>
              {uploading ? t.uploading : t.savePhoto}
            </Button>
            <Button variant="outline" size="sm" onClick={() => setPreview(null)} disabled={uploading}>
              {t.cancel}
            </Button>
          </div>
          <p className="max-w-xs text-sm text-ink-muted">{t.photoHelp}</p>
        </div>
      ) : null}

      {status.kind === "preparing" ? (
        <p role="status" className="text-sm text-ink-muted">
          {t.preparingPhoto}
        </p>
      ) : null}
      {status.kind === "saved" ? <FormMessage tone="success">{t.photoSaved}</FormMessage> : null}
      {status.kind === "error" ? <FormMessage tone="error">{t.photoErrors[status.message]}</FormMessage> : null}
    </div>
  );
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return (parts[0]?.[0] ?? "") + (parts.length > 1 ? (parts.at(-1)?.[0] ?? "") : "");
}

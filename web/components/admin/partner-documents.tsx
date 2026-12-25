"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, ExternalLink, FileX2, Maximize, RotateCw, X, ZoomIn, ZoomOut } from "lucide-react";
import type { DocumentStatus, DocumentType } from "@/lib/db/schema/enums";
import type { Messages } from "@/lib/i18n/messages";
import { fmt } from "@/lib/i18n/format";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { cn } from "@/lib/utils/cn";

export type PartnerDocumentItem = {
  type: DocumentType;
  label: string;
  /** null = required but not uploaded. */
  fileId: string | null;
  status: DocumentStatus | null;
  note: string | null;
};

const ZOOMS = [1, 1.5, 2, 3, 4] as const;

const STATUS_CLASS: Record<DocumentStatus, string> = {
  pending: "bg-amber-100 text-amber-800",
  accepted: "bg-green-50 text-green-700",
  rejected: "bg-red-50 text-red-600",
};

/**
 * A partner's documents for staff (P3-T05): thumbnails with their review status, and a
 * full-screen viewer with zoom, rotate and previous/next, so the ID can be compared with the
 * selfie. Images come from `/api/files/{id}` (session-checked, `private, no-store`).
 */
export function PartnerDocuments({ items, t }: { items: PartnerDocumentItem[]; t: Messages["admin"]["pt"] }) {
  const hydrated = useHydrated();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const viewable = items.filter((d): d is PartnerDocumentItem & { fileId: string } => Boolean(d.fileId));
  const [open, setOpen] = useState<number | null>(null);
  const [zoom, setZoom] = useState(0); // index into ZOOMS
  const [turns, setTurns] = useState(0); // quarter turns

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open !== null && !dialog.open) dialog.showModal();
    if (open === null && dialog.open) dialog.close();
  }, [open]);

  function show(index: number) {
    setZoom(0);
    setTurns(0);
    setOpen((index + viewable.length) % viewable.length);
  }

  const current = open === null ? null : viewable[open];
  const scale = ZOOMS[zoom]!;
  const zoomIn = () => setZoom((z) => Math.min(z + 1, ZOOMS.length - 1));
  const zoomOut = () => setZoom((z) => Math.max(z - 1, 0));

  function onKeyDown(event: React.KeyboardEvent) {
    if (open === null) return;
    const actions: Record<string, () => void> = {
      "+": zoomIn,
      "=": zoomIn,
      "-": zoomOut,
      "0": () => setZoom(0),
      r: () => setTurns((n) => n + 1),
      ArrowLeft: () => show(open - 1),
      ArrowRight: () => show(open + 1),
    };
    const action = actions[event.key];
    if (action) {
      event.preventDefault();
      action();
    }
  }

  const toolButton = "grid size-11 place-items-center rounded-full text-white hover:bg-white/15 disabled:opacity-40";

  return (
    <>
      <ul className="grid grid-cols-3 gap-3 sm:grid-cols-4" data-testid="partner-documents">
        {items.map((doc) => {
          const index = viewable.findIndex((v) => v.type === doc.type);
          return (
            <li key={doc.type} className="space-y-1.5" data-testid={`doc-${doc.type}`}>
              {doc.fileId ? (
                <button
                  type="button"
                  onClick={() => show(index)}
                  disabled={!hydrated}
                  aria-label={fmt(t.openDoc, { doc: doc.label })}
                  className="block aspect-3/4 w-full overflow-hidden rounded-md border border-border bg-navy-50 hover:border-navy-700 focus-visible:outline-2 focus-visible:outline-navy-700"
                >
                  {/* Private, session-checked file route: next/image would cache it. */}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={`/api/files/${doc.fileId}`} alt="" loading="lazy" className="size-full object-contain" />
                </button>
              ) : (
                <div className="grid aspect-3/4 w-full place-items-center rounded-md border-2 border-dashed border-border bg-surface p-2 text-center text-xs text-ink-muted">
                  <span className="space-y-1">
                    <FileX2 aria-hidden="true" className="mx-auto size-6 text-ink-subtle" />
                    <span className="block">{t.docMissing}</span>
                  </span>
                </div>
              )}
              <p className="text-sm font-semibold">{doc.label}</p>
              {doc.status ? (
                <span className={cn("inline-block rounded-full px-2 py-0.5 text-xs font-semibold", STATUS_CLASS[doc.status])} data-testid={`doc-${doc.type}-status`}>
                  {t.docStatus[doc.status]}
                </span>
              ) : null}
              {doc.note ? <p className="text-xs text-ink-muted">{fmt(t.docNote, { note: doc.note })}</p> : null}
            </li>
          );
        })}
      </ul>

      <dialog
        ref={dialogRef}
        aria-label={current?.label ?? t.documentsTitle}
        onClose={() => setOpen(null)}
        onKeyDown={onKeyDown}
        className="m-0 h-dvh max-h-none w-screen max-w-none bg-ink p-0 text-white backdrop:bg-ink dark:bg-navy-900 dark:backdrop:bg-navy-900"
      >
        {current ? (
          <div className="flex h-full flex-col">
            <div className="flex flex-wrap items-center justify-end gap-1 border-b border-white/15 px-3 py-2">
              <p className="min-w-0 basis-full truncate px-1 font-semibold sm:mr-auto sm:basis-auto">
                {current.label}
                {viewable.length > 1 ? <span className="ml-2 text-sm font-normal text-white/70">{fmt(t.viewer.position, { n: open! + 1, total: viewable.length })}</span> : null}
              </p>
              <button type="button" onClick={zoomOut} disabled={zoom === 0} aria-label={t.viewer.zoomOut} className={toolButton}>
                <ZoomOut aria-hidden="true" className="size-5" />
              </button>
              <span className="w-14 text-center text-sm tabular-nums" data-testid="viewer-zoom" aria-live="polite">
                {Math.round(scale * 100)}%
              </span>
              <button type="button" onClick={zoomIn} disabled={zoom === ZOOMS.length - 1} aria-label={t.viewer.zoomIn} className={toolButton}>
                <ZoomIn aria-hidden="true" className="size-5" />
              </button>
              <button type="button" onClick={() => setZoom(0)} aria-label={t.viewer.fit} className={toolButton}>
                <Maximize aria-hidden="true" className="size-5" />
              </button>
              <button type="button" onClick={() => setTurns((n) => n + 1)} aria-label={t.viewer.rotate} className={toolButton}>
                <RotateCw aria-hidden="true" className="size-5" />
              </button>
              <a href={`/api/files/${current.fileId}`} target="_blank" rel="noreferrer" aria-label={t.viewer.openTab} className={toolButton}>
                <ExternalLink aria-hidden="true" className="size-5" />
              </a>
              <button type="button" onClick={() => setOpen(null)} aria-label={t.viewer.close} className={toolButton}>
                <X aria-hidden="true" className="size-6" />
              </button>
            </div>

            <div className="relative min-h-0 flex-1">
              <div className={cn("size-full overflow-auto p-4", scale === 1 && "grid place-items-center")}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  key={current.fileId}
                  src={`/api/files/${current.fileId}`}
                  alt={current.label}
                  data-testid="viewer-image"
                  style={{
                    transform: `rotate(${turns * 90}deg)`,
                    ...(scale === 1 ? {} : { width: `${scale * 100}%`, maxWidth: "none" }),
                  }}
                  className={cn("transition-transform", scale === 1 ? "max-h-full max-w-full object-contain" : "h-auto")}
                />
              </div>
              {viewable.length > 1 ? (
                <>
                  <button
                    type="button"
                    onClick={() => show(open! - 1)}
                    aria-label={t.viewer.previous}
                    className="absolute top-1/2 left-3 grid size-12 -translate-y-1/2 place-items-center rounded-full bg-ink/70 text-white hover:bg-ink dark:bg-navy-900/70 dark:hover:bg-navy-900"
                  >
                    <ChevronLeft aria-hidden="true" className="size-6" />
                  </button>
                  <button
                    type="button"
                    onClick={() => show(open! + 1)}
                    aria-label={t.viewer.next}
                    className="absolute top-1/2 right-3 grid size-12 -translate-y-1/2 place-items-center rounded-full bg-ink/70 text-white hover:bg-ink dark:bg-navy-900/70 dark:hover:bg-navy-900"
                  >
                    <ChevronRight aria-hidden="true" className="size-6" />
                  </button>
                </>
              ) : null}
            </div>
          </div>
        ) : null}
      </dialog>
    </>
  );
}

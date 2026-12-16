"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { X } from "lucide-react";
import type { PopupView } from "@/lib/cms/popups";
import { track } from "@/lib/analytics/track";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils/cn";

/*
 * The popup's overlay (AC-T22, 09 §7.12), loaded only when its trigger fires: a native modal
 * <dialog> (focus kept inside, Esc closes), a bottom sheet on phones and centred above 640 px.
 * Close, Esc or a tap outside closes it; its button sends `popup_clicked`.
 */

export type PopupText = { close: string };

export default function PopupDialog({ popup, t, onClose }: { popup: PopupView; t: PopupText; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);

  // Leaving the page removes the element, and the overlay with it; a second showModal on an open one does nothing.
  useEffect(() => {
    ref.current!.showModal();
  }, []);

  // Counted, then closed (a link on this site would otherwise leave it open over the next page).
  const clicked = () => {
    track("popup_clicked", { popup: popup.id, surface: popup.audience });
    ref.current?.close();
  };

  return (
    <dialog
      ref={ref}
      aria-labelledby="popup-title"
      data-testid="popup"
      data-popup={popup.id}
      onClose={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) event.currentTarget.close();
      }}
      className="m-0 mt-auto w-full max-w-none rounded-t-(--radius-xl) bg-surface p-0 text-ink backdrop:bg-ink/50 dark:backdrop:bg-navy-900/80 sm:m-auto sm:max-w-md sm:rounded-(--radius-xl)"
    >
      <div className="relative space-y-3 p-5">
        <button
          type="button"
          aria-label={t.close}
          onClick={() => ref.current?.close()}
          className="absolute top-3 right-3 grid size-10 place-items-center rounded-full text-ink-muted hover:bg-navy-50 focus-visible:outline-2 focus-visible:outline-navy-700"
        >
          <X aria-hidden="true" className="size-5" />
        </button>
        {popup.image ? (
          // eslint-disable-next-line @next/next/no-img-element -- already sized and compressed; served by /api/files
          <img src={popup.image.src} alt={popup.image.alt} width={popup.image.width} height={popup.image.height} className="h-auto max-h-48 w-full rounded-(--radius-lg) object-cover" />
        ) : null}
        <h2 id="popup-title" className="pr-10 text-xl font-bold">
          {popup.title}
        </h2>
        <p className="text-ink-muted">{popup.body}</p>
        {popup.cta ? (
          popup.cta.external ? (
            <a href={popup.cta.href} target="_blank" rel="noopener noreferrer" onClick={clicked} className={cn(buttonVariants({ variant: "cta", block: true }))}>
              {popup.cta.label}
            </a>
          ) : (
            <Link href={popup.cta.href} onClick={clicked} className={cn(buttonVariants({ variant: "cta", block: true }))}>
              {popup.cta.label}
            </Link>
          )
        ) : null}
      </div>
    </dialog>
  );
}

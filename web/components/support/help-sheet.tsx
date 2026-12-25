"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronRight, CircleHelp, LifeBuoy, MessageCircle, Phone } from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";
import { Button, buttonVariants } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { cn } from "@/lib/utils/cn";

/**
 * Help & support sheet (P2-T12, FR-A-09): call, WhatsApp (message prefilled on the server, with the
 * booking code when there is one) and the FAQ. Links are built on the server from app_settings;
 * when the owner hasn't set a number yet, only the FAQ is offered.
 */
export function HelpSheet({
  call,
  whatsappHref,
  faqHref,
  t,
  className,
  rowHint,
}: {
  call: { href: string; label: string } | null;
  whatsappHref: string | null;
  faqHref: string;
  t: Messages["help"];
  className?: string;
  /** Opens from a full-width list row with this line under the label (the profile), not a button. */
  rowHint?: string;
}) {
  const [open, setOpen] = useState(false);
  const link = "flex items-center gap-3 rounded-md border border-border p-3 text-sm font-semibold hover:bg-navy-50";

  return (
    <>
      {rowHint ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className={cn("flex min-h-12 w-full items-center gap-3 px-4 py-3 text-left text-ink hover:bg-navy-50", className)}
        >
          <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-md bg-navy-50 text-navy-700">
            <LifeBuoy className="size-5" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block font-semibold">{t.button}</span>
            <span className="block text-sm text-ink-muted">{rowHint}</span>
          </span>
          <ChevronRight aria-hidden="true" className="size-5 shrink-0 text-ink-subtle" />
        </button>
      ) : (
        <Button variant="outline" size="sm" onClick={() => setOpen(true)} className={className}>
          <LifeBuoy aria-hidden="true" />
          {t.button}
        </Button>
      )}
      <Sheet open={open} onClose={() => setOpen(false)} title={t.title} closeLabel={t.close}>
        <p className="text-sm text-ink-muted">{call || whatsappHref ? t.body : t.noNumber}</p>
        <ul className="space-y-2">
          {call ? (
            <li>
              <a href={call.href} className={cn(link, "text-navy-700")}>
                <Phone aria-hidden="true" className="size-5 shrink-0" />
                <span>
                  <span className="block">{t.call}</span>
                  <span className="text-xs font-medium text-ink-muted tabular-nums">{call.label}</span>
                </span>
              </a>
            </li>
          ) : null}
          {whatsappHref ? (
            <li>
              <a href={whatsappHref} target="_blank" rel="noreferrer" className={cn(link, "text-green-700")} data-testid="help-whatsapp">
                <MessageCircle aria-hidden="true" className="size-5 shrink-0" />
                {t.whatsapp}
              </a>
            </li>
          ) : null}
          <li>
            <Link href={faqHref} className={cn(link, "text-navy-700")}>
              <CircleHelp aria-hidden="true" className="size-5 shrink-0" />
              {t.faq}
            </Link>
          </li>
        </ul>
        <button type="button" onClick={() => setOpen(false)} className={buttonVariants({ variant: "ghost", block: true })}>
          {t.close}
        </button>
      </Sheet>
    </>
  );
}

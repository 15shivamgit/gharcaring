"use client";

import { useState, useSyncExternalStore } from "react";
import { Loader2, Share2 } from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";
import { fmt } from "@/lib/i18n/format";
import { Button } from "@/components/ui/button";

const noopSubscribe = () => () => {};

/** True only in a browser that can share a PDF file (Android Chrome, iOS Safari); false on the server. */
function canSharePdf(): boolean {
  try {
    return typeof navigator.canShare === "function" && navigator.canShare({ files: [new File([""], "invoice.pdf", { type: "application/pdf" })] });
  } catch {
    return false;
  }
}

/**
 * "Share" for the invoice PDF (P7-T07, 08 §2): fetches the PDF and opens the phone's share sheet
 * with it (WhatsApp, Drive…). Shown only where the browser can share files; the Download link next
 * to it works everywhere.
 */
export function InvoiceShare({ href, fileName, number, t }: { href: string; fileName: string; number: string; t: Messages["invoice"] }) {
  const supported = useSyncExternalStore(noopSubscribe, canSharePdf, () => false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  if (!supported) return null;

  async function share() {
    setBusy(true);
    setFailed(false);
    try {
      const response = await fetch(href, { cache: "no-store" });
      if (!response.ok) throw new Error(String(response.status));
      const file = new File([await response.blob()], fileName, { type: "application/pdf" });
      await navigator.share({ files: [file], title: fmt(t.shareTitle, { number }) });
    } catch (error) {
      // Closing the share sheet isn't a failure.
      if (!(error instanceof DOMException && error.name === "AbortError")) setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button variant="outline" size="sm" onClick={share} disabled={busy} data-testid="invoice-share">
        {busy ? <Loader2 aria-hidden="true" className="animate-spin" /> : <Share2 aria-hidden="true" />}
        {t.share}
      </Button>
      {failed ? (
        <p role="alert" className="w-full text-sm text-red-600">
          {t.shareFailed}
        </p>
      ) : null}
    </>
  );
}

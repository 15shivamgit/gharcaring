"use client";

import { useState, useTransition } from "react";
import { Download, Loader2 } from "lucide-react";
import type { ExportResult } from "@/lib/actions/admin-exports";
import type { DeniedResult } from "@/lib/auth/admin-action";
import { fmt } from "@/lib/i18n/format";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/auth/form-message";

/*
 * Export the list as it is filtered on screen (AC-T02, 09 §6.7c, ADR-033). The server action gets
 * the page's URL query, checks `*.export`, writes the audit row and returns the CSV, which is
 * saved here. XLSX and PDF join this menu with the finance views (AC-T15).
 */

export const EXPORT_CAP = 10_000;

type Labels = { exportCsv: string; exporting: string; exported: string; exportCapped: string; exportFailed: string };

/** Hands a text file to the browser's downloads. */
export function saveText(filename: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export function ExportMenu<Q>({ action, query, labels }: { action: (query: Q) => Promise<ExportResult | DeniedResult>; query: Q; labels: Labels }) {
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  function run() {
    setMessage(null);
    startTransition(async () => {
      try {
        const result = await action(query);
        if (!result.ok) return setMessage({ tone: "error", text: labels.exportFailed });
        saveText(result.filename, result.csv, "text/csv;charset=utf-8");
        setMessage({
          tone: "success",
          text: result.capped ? fmt(labels.exportCapped, { max: EXPORT_CAP.toLocaleString("en-IN") }) : fmt(labels.exported, { rows: result.rows }),
        });
      } catch {
        setMessage({ tone: "error", text: labels.exportFailed });
      }
    });
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <Button variant="outline" size="sm" onClick={run} disabled={pending} aria-busy={pending}>
        {pending ? <Loader2 aria-hidden="true" className="animate-spin" /> : <Download aria-hidden="true" />}
        {pending ? labels.exporting : labels.exportCsv}
      </Button>
      {message ? <FormMessage tone={message.tone}>{message.text}</FormMessage> : null}
    </div>
  );
}

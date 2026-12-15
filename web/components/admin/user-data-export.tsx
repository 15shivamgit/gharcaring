"use client";

import { useState, useTransition } from "react";
import { Download, Loader2 } from "lucide-react";
import type { UserDataResult } from "@/lib/actions/admin-exports";
import type { DeniedResult } from "@/lib/auth/admin-action";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/auth/form-message";
import { saveText } from "@/components/admin/kit/export-menu";
import type { Messages } from "@/lib/i18n/messages";

/** "Download data (JSON)" for a DPDP access request (P8-T02): the server checks and audits it. */
export function UserDataExport({
  userId,
  action,
  t,
}: {
  userId: string;
  action: (userId: string) => Promise<UserDataResult | DeniedResult>;
  t: Messages["admin"]["privacy"];
}) {
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  function run() {
    setMessage(null);
    startTransition(async () => {
      try {
        const result = await action(userId);
        if (!result.ok) return setMessage({ tone: "error", text: t.exportFailed });
        saveText(result.filename, result.json, "application/json;charset=utf-8");
        setMessage({ tone: "success", text: t.exported });
      } catch {
        setMessage({ tone: "error", text: t.exportFailed });
      }
    });
  }

  return (
    <div className="space-y-2">
      <Button variant="outline" size="sm" onClick={run} disabled={pending} aria-busy={pending} data-testid="user-data-export">
        {pending ? <Loader2 aria-hidden="true" className="animate-spin" /> : <Download aria-hidden="true" />}
        {pending ? t.exporting : t.export}
      </Button>
      {message ? <FormMessage tone={message.tone}>{message.text}</FormMessage> : null}
    </div>
  );
}

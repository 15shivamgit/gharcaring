"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";
import { cancelBroadcastAction } from "@/lib/actions/admin-comms";
import { useRunner } from "@/components/admin/kit/use-runner";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { FormMessage } from "@/components/auth/form-message";

/** Cancels a scheduled broadcast after a confirm (AC-T08). Success refreshes the list. */
export function BroadcastCancel({ id, title, t, te }: { id: string; title: string; t: Messages["admin"]["comms"]; te: Messages["errors"] }) {
  const hydrated = useHydrated();
  const { pending, error, setError, run } = useRunner(te);
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        disabled={!hydrated}
        aria-label={`${t.cancelBroadcast}: ${title}`}
        onClick={() => {
          setError(null);
          setOpen(true);
        }}
        className="text-red-600"
      >
        {t.cancelBroadcast}
      </Button>
      <Sheet open={open} onClose={() => setOpen(false)} title={t.cancelTitle} closeLabel={t.close}>
        <p className="text-sm font-semibold">{title}</p>
        <p className="text-sm">{t.cancelBody}</p>
        {error ? <FormMessage tone="error">{error}</FormMessage> : null}
        <div className="flex flex-col gap-2">
          <Button block variant="danger" disabled={pending} onClick={() => run(() => cancelBroadcastAction(id), () => setOpen(false))}>
            {pending ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
            {t.confirmCancel}
          </Button>
          <Button block variant="ghost" onClick={() => setOpen(false)}>
            {t.keep}
          </Button>
        </div>
      </Sheet>
    </>
  );
}

"use client";

import { useState } from "react";
import { Trash2 } from "lucide-react";
import { deleteAddressAction } from "@/lib/actions/addresses";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { fmt } from "@/lib/i18n/format";
import type { Messages } from "@/lib/i18n/messages";

/** Delete with a confirm step (P1-T08). The confirm button posts the delete form. */
export function DeleteAddressButton({
  id,
  summary,
  t,
}: {
  id: string;
  summary: string;
  t: Messages["addresses"];
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="ghost" size="sm" onClick={() => setOpen(true)} className="text-red-600 hover:bg-red-50">
        <Trash2 aria-hidden="true" />
        {t.delete}
      </Button>
      <Sheet open={open} onClose={() => setOpen(false)} title={t.deleteTitle} closeLabel={t.picker.close}>
        <p className="text-ink-muted">{fmt(t.deleteBody, { address: summary })}</p>
        <form action={deleteAddressAction} onSubmit={() => setOpen(false)} className="flex flex-col gap-2 sm:flex-row-reverse">
          <input type="hidden" name="id" value={id} />
          <Button type="submit" variant="danger" block>
            {t.deleteConfirm}
          </Button>
          <Button variant="outline" block onClick={() => setOpen(false)}>
            {t.cancel}
          </Button>
        </form>
      </Sheet>
    </>
  );
}

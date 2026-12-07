"use client";

import { useId, useState, type ReactNode } from "react";
import { Sheet } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/auth/form-message";

/*
 * The destructive-action dialog with a required reason (AC-T02, 09 §5). The reason is trimmed and
 * must be at least `minLength` characters; the caller runs the action and shows its error.
 * The reason starts empty each time the dialog opens.
 */

export function ConfirmWithReason({
  open,
  onClose,
  onConfirm,
  title,
  body,
  reasonLabel,
  reasonNeeded,
  confirmLabel,
  keepLabel,
  pendingLabel,
  closeLabel,
  pending = false,
  error,
  minLength = 1,
  maxLength = 500,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: (reason: string) => void;
  title: string;
  body?: ReactNode;
  reasonLabel: string;
  reasonNeeded: string;
  confirmLabel: string;
  keepLabel: string;
  pendingLabel: string;
  closeLabel: string;
  pending?: boolean;
  /** The action's error, shown under the reason. */
  error?: ReactNode;
  minLength?: number;
  maxLength?: number;
}) {
  const id = useId();
  const [reason, setReason] = useState("");
  const [needed, setNeeded] = useState(false);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setReason("");
      setNeeded(false);
    }
  }

  return (
    <Sheet open={open} onClose={onClose} title={title} closeLabel={closeLabel}>
      {body ? <div className="text-sm text-ink-muted">{body}</div> : null}
      <label htmlFor={id} className="block text-sm font-semibold">
        {reasonLabel}
      </label>
      <textarea
        id={id}
        rows={2}
        maxLength={maxLength}
        value={reason}
        aria-invalid={needed || undefined}
        onChange={(event) => {
          setReason(event.target.value);
          setNeeded(false);
        }}
        className="w-full rounded-[10px] border border-border bg-surface px-3 py-2 text-sm text-ink focus:border-navy-700 focus:outline-none aria-invalid:border-red-600"
      />
      {needed ? <FormMessage tone="error">{reasonNeeded}</FormMessage> : error}
      <div className="flex flex-col gap-2 sm:flex-row-reverse">
        <Button
          variant="danger"
          block
          disabled={pending}
          aria-busy={pending}
          onClick={() => {
            const text = reason.trim();
            if (text.length < minLength) return setNeeded(true);
            onConfirm(text);
          }}
        >
          {pending ? pendingLabel : confirmLabel}
        </Button>
        <Button variant="outline" block onClick={onClose} disabled={pending}>
          {keepLabel}
        </Button>
      </div>
    </Sheet>
  );
}

"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { Button } from "@/components/ui/button";

/** "Copy" next to the referral code (P9-T02): says "Copied" for 2 s; no clipboard, no change. */
export function CopyCode({ code, copy, copied }: { code: string; copy: string; copied: string }) {
  const [done, setDone] = useState(false);
  async function onCopy() {
    try {
      await navigator.clipboard.writeText(code);
      setDone(true);
      setTimeout(() => setDone(false), 2000);
    } catch {
      // Clipboard blocked: the code is on screen to copy by hand.
    }
  }
  return (
    <Button type="button" variant="light" size="sm" onClick={onCopy} aria-live="polite">
      {done ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
      {done ? copied : copy}
    </Button>
  );
}

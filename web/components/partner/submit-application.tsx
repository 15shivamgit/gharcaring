"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { Loader2 } from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";
import { submitApplicationAction } from "@/lib/actions/partner-onboarding";
import type { WizardTarget } from "@/lib/mechanics/wizard";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/auth/form-message";

/** The review screen's sticky "Submit application" (P3-T03): draft / rejected → pending_review. */
export function SubmitApplication({
  target,
  missingText,
  resubmit,
  t,
  te,
}: {
  target: WizardTarget;
  /** "Please complete: …" when something required is missing; submitting is then disabled. */
  missingText: string | null;
  resubmit: boolean;
  t: Messages["partner"]["onb"];
  te: Messages["errors"];
}) {
  const router = useRouter();
  const hydrated = useHydrated();
  const [problem, setProblem] = useState<string | null>(null);
  const [submitting, startSubmit] = useTransition();

  function submit() {
    setProblem(null);
    startSubmit(async () => {
      try {
        const result = await submitApplicationAction(target.mechanicId);
        if (!result.ok) return setProblem(result.code in te ? te[result.code as keyof typeof te] : te.generic);
        router.push(target.done);
      } catch {
        setProblem(navigator.onLine ? te.generic : te.network);
      }
    });
  }

  return (
    <div data-own-bottom-bar className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-border bg-surface p-4 md:static md:border-0 md:bg-transparent md:p-0">
      <div className="mx-auto max-w-xl space-y-2 md:mx-0 md:max-w-md lg:max-w-none">
        {missingText ? <FormMessage tone="error">{missingText}</FormMessage> : null}
        {problem ? <FormMessage tone="error">{problem}</FormMessage> : null}
        <Button variant="cta" block className="h-14 text-lg" onClick={submit} disabled={!hydrated || submitting || Boolean(missingText)} aria-busy={submitting}>
          {submitting ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
          {submitting ? t.submitting : resubmit ? t.resubmit : t.submit}
        </Button>
      </div>
    </div>
  );
}

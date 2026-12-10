"use client";

import { useState } from "react";
import { Loader2, RotateCcw } from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";
import type { Locale } from "@/lib/i18n/config";
import { fmt } from "@/lib/i18n/format";
import { formatDateTimeIST } from "@/lib/utils/dates";
import { resetTemplateAction, restoreTemplateAction } from "@/lib/actions/admin-comms";
import { useRunner } from "@/components/admin/kit/use-runner";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { FormMessage } from "@/components/auth/form-message";

export type VersionItem = { id: string; version: number; isActive: boolean; titleEn: string; bodyEn: string; note: string | null; by: string | null; createdAt: Date };

/**
 * A template's versions (AC-T08, 09 §6.6), newest first: who, when, the note; Restore copies one as
 * a new version, "Back to default" turns them all off. Success refreshes the page.
 */
export function TemplateVersions({ type, versions, locale, t, te }: { type: string; versions: VersionItem[]; locale: Locale; t: Messages["admin"]["comms"]; te: Messages["errors"] }) {
  const hydrated = useHydrated();
  const { pending, error, setError, run } = useRunner(te);
  const [confirm, setConfirm] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [working, setWorking] = useState<string | null>(null);
  const edited = versions.some((v) => v.isActive);

  function restore(id: string) {
    setDone(null);
    setWorking(id);
    run(
      () => restoreTemplateAction(type, id),
      () => setDone(t.restored),
    );
  }

  return (
    <section aria-labelledby="versions-title" className="space-y-3 rounded-(--radius-lg) border border-border bg-surface p-4" data-testid="template-versions">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="versions-title" className="font-semibold">
          {t.versions}
        </h2>
        {edited ? (
          <Button
            variant="outline"
            size="sm"
            disabled={!hydrated}
            onClick={() => {
              setError(null);
              setDone(null);
              setConfirm(true);
            }}
          >
            <RotateCcw aria-hidden="true" />
            {t.reset}
          </Button>
        ) : null}
      </div>
      {done ? <FormMessage tone="success">{done}</FormMessage> : null}
      {error && !confirm ? <FormMessage tone="error">{error}</FormMessage> : null}
      {versions.length === 0 ? (
        <p className="text-sm text-ink-muted">{t.noVersions}</p>
      ) : (
        <ol className="divide-y divide-border">
          {versions.map((v) => (
            <li key={v.id} className="flex flex-wrap items-start justify-between gap-3 py-3" data-version={v.version}>
              <div className="min-w-0 space-y-0.5">
                <p className="text-sm font-semibold">
                  v{v.version}
                  {v.isActive ? <span className="ml-2 rounded-full bg-green-50 px-2 py-0.5 text-xs text-green-700">{t.inUse}</span> : null}
                </p>
                <p className="truncate text-sm">{v.titleEn}</p>
                <p className="line-clamp-2 text-xs text-ink-muted">{v.bodyEn}</p>
                <p className="text-xs text-ink-muted">
                  {fmt(t.byWhen, { name: v.by ?? t.someone, when: formatDateTimeIST(v.createdAt, locale) })}
                  {v.note ? ` · ${v.note}` : ""}
                </p>
              </div>
              {v.isActive ? null : (
                <Button variant="ghost" size="sm" disabled={!hydrated || pending} onClick={() => restore(v.id)}>
                  {pending && working === v.id ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
                  {t.restore}
                </Button>
              )}
            </li>
          ))}
        </ol>
      )}

      <Sheet open={confirm} onClose={() => setConfirm(false)} title={t.resetTitle} closeLabel={t.close}>
        <p className="text-sm">{t.resetBody}</p>
        {confirm && error ? <FormMessage tone="error">{error}</FormMessage> : null}
        <div className="flex flex-col gap-2">
          <Button
            block
            disabled={pending}
            onClick={() =>
              run(
                () => resetTemplateAction(type),
                () => {
                  setConfirm(false);
                  setDone(t.resetDone);
                },
              )
            }
          >
            {pending ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
            {t.resetConfirm}
          </Button>
          <Button block variant="ghost" onClick={() => setConfirm(false)}>
            {t.cancel}
          </Button>
        </div>
      </Sheet>
    </section>
  );
}

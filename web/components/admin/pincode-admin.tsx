"use client";

import { useRef, useState, useTransition } from "react";
import { FileUp, Loader2, Upload } from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";
import { fmt } from "@/lib/i18n/format";
import { PINCODE_IMPORT_MAX_LINES } from "@/lib/areas/pincode-import";
import { importPincodesAction, setPincodeActiveAction, type ImportPincodesResult } from "@/lib/actions/admin-areas";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/auth/form-message";

/*
 * PIN codes at /admin/areas (P4-T05, 09 §6.4): a row's on / off switch and the import box
 * (`pincode,city[,active]` lines, or a .csv file read into the box). The server checks every line.
 */

type T = Messages["admin"]["ar"];

/** Switch one PIN on or off. */
export function PincodeSwitch({ pincode, active, t, te }: { pincode: string; active: boolean; t: T; te: Messages["errors"] }) {
  const [pending, startTransition] = useTransition();
  const [problem, setProblem] = useState<string | null>(null);

  function toggle() {
    setProblem(null);
    startTransition(async () => {
      try {
        const result = await setPincodeActiveAction(pincode, !active);
        if (!result.ok) setProblem(result.code in te ? te[result.code as keyof typeof te] : te.generic);
      } catch {
        setProblem(te.generic);
      }
    });
  }

  return (
    <span className="inline-flex flex-col items-end gap-1">
      <Button type="button" variant="ghost" size="sm" onClick={toggle} disabled={pending} aria-busy={pending} aria-label={fmt(active ? t.switchOffPin : t.switchOnPin, { pincode })}>
        {pending ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
        {active ? t.switchOff : t.switchOn}
      </Button>
      {problem ? <span className="text-xs text-red-600">{problem}</span> : null}
    </span>
  );
}

/** The import box. */
export function PincodeImport({ t, te }: { t: T; te: Messages["errors"] }) {
  const [text, setText] = useState("");
  const [result, setResult] = useState<ImportPincodesResult | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const file = useRef<HTMLInputElement>(null);

  async function readFile(event: React.ChangeEvent<HTMLInputElement>) {
    const picked = event.target.files?.[0];
    if (!picked) return;
    setText(await picked.text());
    setResult(null);
    event.target.value = "";
  }

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setProblem(null);
    setResult(null);
    if (!text.trim()) return setProblem(t.importEmpty);
    startTransition(async () => {
      try {
        const r = await importPincodesAction(text);
        if (r.ok) {
          setResult(r);
          if (r.skipped.length === 0) setText("");
        } else setProblem(r.code === "TOO_MANY" ? fmt(t.importTooMany, { max: PINCODE_IMPORT_MAX_LINES }) : r.code === "VALIDATION" ? t.importEmpty : (te[r.code as keyof typeof te] ?? te.generic));
      } catch {
        setProblem(navigator.onLine ? te.generic : te.network);
      }
    });
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-3" data-testid="pincode-import">
      <label className="block space-y-1 text-sm font-medium">
        <span>{t.importLabel}</span>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={6}
          spellCheck={false}
          placeholder={"851101,Begusarai\n851129,Begusarai,1\n848201,Begusarai,0"}
          className="w-full rounded-[10px] border border-border bg-surface px-3 py-2 font-mono text-sm text-ink focus:border-navy-700 focus:outline-none"
        />
        <span className="block text-xs font-normal text-ink-muted">{fmt(t.importHint, { max: PINCODE_IMPORT_MAX_LINES })}</span>
      </label>
      <div className="flex flex-wrap gap-2">
        <input ref={file} type="file" accept=".csv,text/csv,text/plain" onChange={readFile} className="sr-only" tabIndex={-1} aria-hidden="true" />
        <Button type="button" variant="outline" size="sm" onClick={() => file.current?.click()}>
          <FileUp aria-hidden="true" />
          {t.importFile}
        </Button>
        <Button type="submit" size="sm" disabled={pending} aria-busy={pending}>
          {pending ? <Loader2 aria-hidden="true" className="animate-spin" /> : <Upload aria-hidden="true" />}
          {t.importSubmit}
        </Button>
      </div>
      {problem ? <FormMessage tone="error">{problem}</FormMessage> : null}
      {result?.ok ? (
        <div role="status" className="space-y-1 rounded-md border border-border bg-navy-50 p-3 text-sm" data-testid="pincode-import-result">
          <p className="font-semibold">{fmt(t.importDone, { added: result.added, updated: result.updated, skipped: result.skipped.length })}</p>
          {result.skipped.length ? (
            <ul className="list-disc pl-5 text-ink-muted">
              {result.skipped.slice(0, 10).map((s) => (
                <li key={`${s.line}-${s.reason}`}>{fmt(t.importSkip, { line: s.line, reason: t.skipReasons[s.reason] })}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </form>
  );
}

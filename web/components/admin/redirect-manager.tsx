"use client";

import { useRef, useState } from "react";
import { ArrowRight, Pencil, Trash2, Upload } from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";
import { fmt } from "@/lib/i18n/format";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/auth/form-message";
import { useRunner, type RunnerResult } from "@/components/admin/kit/use-runner";

/*
 * Website → Redirects (AC-T21, 09 §7.11): one form for a new redirect or the one being edited, a
 * CSV import (a file or pasted lines), and the list with its hit counts. Old addresses have no
 * language (`/services/ac-repair` covers /en and /hi). Fields stay disabled until hydrated.
 */

type T = Messages["admin"]["redirects"];
export type RedirectView = { id: string; from: string; to: string; status: number; source: "auto" | "manual" | "import"; hits: number; lastHit: string | null };
type ImportOutcome = { added: number; updated: number; problems: { line: number; reason: keyof T["reasons"] }[] };
type Actions = {
  save: (id: string | null, input: { from: string; to: string; status: number }) => Promise<RunnerResult>;
  remove: (id: string) => Promise<RunnerResult>;
  importCsv: (text: string) => Promise<RunnerResult & Partial<ImportOutcome>>;
};

const input = "h-11 w-full rounded-[10px] border border-border bg-surface px-3 text-sm text-ink focus:border-navy-700 focus:outline-none";

export function RedirectManager({ rows, actions, t, te }: { rows: RedirectView[]; actions: Actions; t: T; te: Messages["errors"] }) {
  const hydrated = useHydrated();
  const form = useRunner(te);
  const list = useRunner(te);
  const csv = useRunner(te);
  const [editing, setEditing] = useState<string | null>(null);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [status, setStatus] = useState(301);
  const [notice, setNotice] = useState<string | null>(null);
  const [listNotice, setListNotice] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [outcome, setOutcome] = useState<ImportOutcome | null>(null);
  const [query, setQuery] = useState("");
  const formRef = useRef<HTMLFormElement>(null);

  const reset = () => {
    setEditing(null);
    setFrom("");
    setTo("");
    setStatus(301);
  };

  const edit = (row: RedirectView) => {
    setEditing(row.id);
    setFrom(row.from);
    setTo(row.to);
    setStatus(row.status);
    setNotice(null);
    formRef.current?.scrollIntoView({ block: "nearest" });
  };

  const q = query.trim().toLowerCase();
  const shown = q ? rows.filter((r) => r.from.toLowerCase().includes(q) || r.to.toLowerCase().includes(q)) : rows;

  return (
    <div className="space-y-5">
      <section aria-labelledby="redirect-form-title" className="space-y-3 rounded-(--radius-lg) border border-border bg-surface p-4">
        <h2 id="redirect-form-title" className="font-semibold">
          {editing ? t.editTitle : t.addTitle}
        </h2>
        <form
          ref={formRef}
          data-testid="redirect-form"
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            setNotice(null);
            const wasEditing = editing;
            form.run(
              () => actions.save(wasEditing, { from, to, status }),
              () => {
                reset();
                setNotice(wasEditing ? t.updated : t.added);
              },
            );
          }}
        >
          <fieldset disabled={!hydrated || form.pending} className="min-w-0 space-y-3">
            <div className="grid gap-3 sm:grid-cols-[1fr_1fr_12rem]">
              <label className="block space-y-1 text-sm font-medium">
                <span>{t.from}</span>
                <input value={from} onChange={(e) => setFrom(e.target.value)} required maxLength={255} placeholder="/services/old-name" autoCapitalize="none" spellCheck={false} className={input} />
              </label>
              <label className="block space-y-1 text-sm font-medium">
                <span>{t.to}</span>
                <input value={to} onChange={(e) => setTo(e.target.value)} required maxLength={255} placeholder="/services/new-name" autoCapitalize="none" spellCheck={false} className={input} />
              </label>
              <label className="block space-y-1 text-sm font-medium">
                <span>{t.status}</span>
                <select value={status} onChange={(e) => setStatus(Number(e.target.value))} className={input}>
                  <option value={301}>{t.s301}</option>
                  <option value={302}>{t.s302}</option>
                </select>
              </label>
            </div>
            <p className="text-xs text-ink-muted">{t.pathHint}</p>
            <div className="flex flex-wrap gap-2">
              <Button type="submit" size="sm">
                {form.pending ? t.saving : editing ? t.save : t.add}
              </Button>
              {editing ? (
                <Button type="button" variant="outline" size="sm" onClick={reset}>
                  {t.cancel}
                </Button>
              ) : null}
            </div>
          </fieldset>
          {form.error ? <FormMessage tone="error">{form.error}</FormMessage> : null}
          {notice ? <FormMessage tone="success">{notice}</FormMessage> : null}
        </form>
      </section>

      <section aria-labelledby="redirect-import-title" className="space-y-3 rounded-(--radius-lg) border border-border bg-surface p-4">
        <div>
          <h2 id="redirect-import-title" className="font-semibold">
            {t.importTitle}
          </h2>
          <p className="text-xs text-ink-muted">{t.importIntro}</p>
        </div>
        <form
          data-testid="redirect-import"
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            setOutcome(null);
            let result: ImportOutcome | null = null;
            csv.run(
              async () => {
                const r = await actions.importCsv(text);
                if (r.ok) result = { added: r.added ?? 0, updated: r.updated ?? 0, problems: r.problems ?? [] };
                return r;
              },
              () => {
                setOutcome(result);
                setText("");
              },
            );
          }}
        >
          <fieldset disabled={!hydrated || csv.pending} className="min-w-0 space-y-3">
            <label className="flex w-fit cursor-pointer items-center gap-2 rounded-[10px] border border-border px-3 py-2 text-sm font-semibold text-navy-700 hover:bg-navy-50">
              <Upload aria-hidden className="size-4" />
              <span>{t.importFile}</span>
              <input
                type="file"
                accept=".csv,text/csv,text/plain"
                className="sr-only"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void file.text().then(setText);
                  e.target.value = "";
                }}
              />
            </label>
            <label className="block space-y-1 text-sm font-medium">
              <span>{t.importText}</span>
              <textarea value={text} onChange={(e) => setText(e.target.value)} rows={4} required spellCheck={false} placeholder={"from,to,status\n/old-page,/services/ac-repair,301"} className="w-full rounded-[10px] border border-border bg-surface px-3 py-2 font-mono text-sm text-ink focus:border-navy-700 focus:outline-none" />
            </label>
            <Button type="submit" size="sm" variant="outline">
              {csv.pending ? t.importing : t.importButton}
            </Button>
          </fieldset>
          {csv.error ? <FormMessage tone="error">{csv.error}</FormMessage> : null}
          {outcome ? (
            <div data-testid="redirect-import-result" className="space-y-1 text-sm">
              <FormMessage tone="success">{fmt(t.imported, { added: outcome.added, updated: outcome.updated })}</FormMessage>
              {outcome.problems.length > 0 ? (
                <div>
                  <p className="font-semibold text-red-600">{fmt(t.rejected, { n: outcome.problems.length })}</p>
                  <ul className="list-disc ps-5 text-ink-muted">
                    {outcome.problems.map((p) => (
                      <li key={`${p.line}-${p.reason}`}>{fmt(t.problemLine, { line: p.line, reason: t.reasons[p.reason] })}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          ) : null}
        </form>
      </section>

      <section aria-labelledby="redirect-list-title" className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 id="redirect-list-title" className="font-semibold">
            {fmt(t.listTitle, { n: rows.length })}
          </h2>
          {rows.length > 0 ? (
            <label className="block w-full space-y-1 text-sm font-medium sm:w-72">
              <span className="sr-only">{t.search}</span>
              <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t.search} className={input} />
            </label>
          ) : null}
        </div>
        {list.error ? <FormMessage tone="error">{list.error}</FormMessage> : null}
        {listNotice ? <FormMessage tone="success">{listNotice}</FormMessage> : null}
        {rows.length === 0 ? <p className="rounded-(--radius-lg) border border-dashed border-border p-6 text-center text-sm text-ink-muted">{t.empty}</p> : null}
        {rows.length > 0 && shown.length === 0 ? <p className="text-sm text-ink-muted">{t.noMatch}</p> : null}
        <ul className="divide-y divide-border rounded-(--radius-lg) border border-border bg-surface" data-testid="redirect-list" hidden={shown.length === 0}>
          {shown.map((row) => (
            <li key={row.id} className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center" data-testid="redirect-row" data-from={row.from}>
              <div className="min-w-0 flex-1 space-y-1">
                <p className="flex flex-wrap items-center gap-x-2 text-sm font-medium break-all">
                  <span>{row.from}</span>
                  <ArrowRight aria-hidden className="size-4 shrink-0 text-ink-muted" />
                  <span className="sr-only">{t.goesTo}</span>
                  <span className="text-navy-700">{row.to}</span>
                </p>
                <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-muted">
                  <span className="rounded-full bg-navy-50 px-2 py-0.5 font-semibold text-navy-700">{row.status}</span>
                  <span>{t.sources[row.source]}</span>
                  <span data-testid="redirect-hits">{fmt(t.hits, { n: row.hits })}</span>
                  <span>{row.lastHit ? fmt(t.lastHit, { at: row.lastHit }) : t.never}</span>
                </p>
              </div>
              {confirming === row.id ? (
                <span className="flex flex-wrap items-center gap-2 text-sm" role="group" aria-label={t.confirmDelete}>
                  <span className="font-semibold text-red-600">{t.confirmDelete}</span>
                  <Button
                    type="button"
                    variant="danger"
                    size="sm"
                    disabled={!hydrated || list.pending}
                    onClick={() => {
                      setListNotice(null);
                      list.run(
                        () => actions.remove(row.id),
                        () => {
                          setConfirming(null);
                          if (editing === row.id) reset();
                          setListNotice(t.deleted);
                        },
                      );
                    }}
                  >
                    {t.deleteYes}
                  </Button>
                  <Button type="button" variant="outline" size="sm" onClick={() => setConfirming(null)}>
                    {t.keep}
                  </Button>
                </span>
              ) : (
                <span className="flex gap-2">
                  <Button type="button" variant="outline" size="sm" disabled={!hydrated} onClick={() => edit(row)} aria-label={fmt(t.editOne, { from: row.from })}>
                    <Pencil aria-hidden className="size-4" />
                    {t.edit}
                  </Button>
                  <Button type="button" variant="ghost" size="sm" disabled={!hydrated} onClick={() => setConfirming(row.id)} aria-label={fmt(t.deleteOne, { from: row.from })}>
                    <Trash2 aria-hidden className="size-4" />
                    {t.delete}
                  </Button>
                </span>
              )}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

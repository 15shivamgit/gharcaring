"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, CheckCircle2, ExternalLink, Loader2, Plus, Trash2 } from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";
import type { Locale } from "@/lib/i18n/config";
import { fmt } from "@/lib/i18n/format";
import { GENERIC_ICON, SERVICE_ICON_KEYS } from "@/lib/catalog/icons";
import type { ServiceForm as ServiceFormValues } from "@/lib/validation/catalog";
import { saveServiceAction } from "@/lib/actions/admin-catalog";
import { Button } from "@/components/ui/button";
import { ServiceIcon } from "@/components/shared/service-icon";
import { FormMessage } from "@/components/auth/form-message";
import { cn } from "@/lib/utils/cn";

/*
 * Staff service editor (P2-T11). Money is typed in rupees and saved as paise on the server.
 * Rows carry a local `uid` for React keys and reordering; rate card rows keep their saved `key`.
 */

type IssueRow = { uid: number; en: string; hi: string };
type RateRow = { uid: number; key?: string; en: string; hi: string; kind: "part" | "labour"; min: string; max: string };
/** A scrap buying rate (P8-T18): rupees per kg / piece to the customer, and GharCare's margin. */
type BuyRow = { uid: number; key?: string; en: string; hi: string; unit: "kg" | "piece"; rate: string; margin: string };
type State = Omit<ServiceFormValues, "commonIssues" | "rateCard" | "buyRates" | "feeRupees" | "sortOrder"> & {
  feeRupees: string;
  sortOrder: string;
  commonIssues: IssueRow[];
  rateCard: RateRow[];
  buyRates: BuyRow[];
};

let nextUid = 1;
const uid = () => nextUid++;

const inputClass =
  "h-11 w-full rounded-[10px] border border-border bg-surface px-3 text-sm text-ink focus:border-navy-700 aria-invalid:border-red-600";
const areaClass =
  "w-full rounded-[10px] border border-border bg-surface px-3 py-2 text-sm text-ink focus:border-navy-700 aria-invalid:border-red-600";

function move<T>(list: T[], from: number, to: number): T[] {
  if (to < 0 || to >= list.length) return list;
  const copy = [...list];
  const [item] = copy.splice(from, 1);
  copy.splice(to, 0, item!);
  return copy;
}

export function ServiceForm({
  id,
  initial,
  locale,
  t,
  te,
}: {
  /** null = create a new service. */
  id: string | null;
  initial: ServiceFormValues;
  locale: Locale;
  t: Messages["admin"]["svc"];
  te: Messages["errors"];
}) {
  const router = useRouter();
  const [form, setForm] = useState<State>(() => ({
    ...initial,
    feeRupees: String(initial.feeRupees),
    sortOrder: String(initial.sortOrder),
    commonIssues: initial.commonIssues.map((i) => ({ uid: uid(), en: i.en, hi: i.hi })),
    rateCard: initial.rateCard.map((r) => ({ uid: uid(), key: r.key, en: r.en, hi: r.hi, kind: r.kind, min: String(r.minRupees), max: String(r.maxRupees) })),
    buyRates: initial.buyRates.map((r) => ({ uid: uid(), key: r.key, en: r.en, hi: r.hi, unit: r.unit, rate: String(r.rateRupees), margin: String(r.marginRupees) })),
  }));
  const [fields, setFields] = useState<string[]>([]);
  const [problem, setProblem] = useState<keyof Messages["errors"] | "checkFields" | null>(null);
  const [saved, setSaved] = useState(false);
  const [slugTaken, setSlugTaken] = useState(false);
  const [pending, startTransition] = useTransition();
  const sending = useRef(false);

  const set = <K extends keyof State>(key: K, value: State[K]) => {
    setSaved(false);
    setForm((f) => ({ ...f, [key]: value }));
  };
  const setIssue = (i: number, patch: Partial<IssueRow>) =>
    set("commonIssues", form.commonIssues.map((row, n) => (n === i ? { ...row, ...patch } : row)));
  const setRate = (i: number, patch: Partial<RateRow>) =>
    set("rateCard", form.rateCard.map((row, n) => (n === i ? { ...row, ...patch } : row)));
  const setBuy = (i: number, patch: Partial<BuyRow>) =>
    set("buyRates", form.buyRates.map((row, n) => (n === i ? { ...row, ...patch } : row)));
  const scrap = form.kind === "scrap";

  const bad = (path: string) => fields.includes(path);
  const invalid = (path: string) => (bad(path) ? { "aria-invalid": true as const, "aria-describedby": `${path}-error` } : {});
  const errorFor = (path: string, text: string = t.fieldError) =>
    bad(path) ? (
      <p id={`${path}-error`} className="text-xs font-semibold text-red-600">
        {text}
      </p>
    ) : null;

  const num = (v: string) => (v.trim() === "" ? Number.NaN : Number(v));

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (sending.current) return;
    sending.current = true;
    setProblem(null);
    setSaved(false);
    const payload: ServiceFormValues = {
      slug: form.slug?.trim(),
      nameEn: form.nameEn,
      nameHi: form.nameHi,
      descriptionEn: form.descriptionEn,
      descriptionHi: form.descriptionHi,
      icon: form.icon,
      feeRupees: scrap ? 0 : num(form.feeRupees),
      commonIssues: form.commonIssues.map(({ en, hi }) => ({ en, hi })),
      rateCard: form.rateCard.map((r) => ({ ...(r.key ? { key: r.key } : {}), en: r.en, hi: r.hi, kind: r.kind, minRupees: num(r.min), maxRupees: num(r.max) })),
      kind: form.kind,
      buyRates: form.buyRates.map((r) => ({ ...(r.key ? { key: r.key } : {}), en: r.en, hi: r.hi, unit: r.unit, rateRupees: num(r.rate), marginRupees: num(r.margin) })),
      isFeatured: form.isFeatured,
      featuredLabelEn: form.isFeatured ? form.featuredLabelEn : "",
      featuredLabelHi: form.isFeatured ? form.featuredLabelHi : "",
      isActive: form.isActive,
      sortOrder: num(form.sortOrder),
    };
    startTransition(async () => {
      try {
        const result = await saveServiceAction(id, payload);
        if (!result.ok) {
          setFields(result.fields ?? []);
          setSlugTaken(result.code === "SLUG_TAKEN");
          // Field problems are shown next to the fields; the bar only points at them.
          setProblem(result.fields?.length ? "checkFields" : result.code in te ? (result.code as keyof Messages["errors"]) : "generic");
          return;
        }
        setFields([]);
        if (!id) {
          router.replace(`/${locale}/admin/services/${result.id}?saved=1`);
          return;
        }
        setForm((f) => ({
          ...f,
          rateCard: f.rateCard.map((r, n) => ({ ...r, key: result.rateKeys[n] ?? r.key })),
          buyRates: f.buyRates.map((r, n) => ({ ...r, key: result.buyKeys[n] ?? r.key })),
        }));
        setSaved(true);
      } catch {
        setProblem(navigator.onLine ? "generic" : "network");
      } finally {
        sending.current = false;
      }
    });
  }

  const iconOptions: string[] = [...SERVICE_ICON_KEYS, GENERIC_ICON];
  if (!iconOptions.includes(form.icon)) iconOptions.push(form.icon);
  const iconLabel = (key: string) => (key in t.icons ? t.icons[key as keyof typeof t.icons] : key);

  const section = "space-y-4 rounded-(--radius-lg) border border-border bg-surface p-4";
  const label = "space-y-1 text-sm font-medium";

  return (
    <form onSubmit={submit} noValidate className="space-y-5" aria-label={id ? t.save : t.create}>
      <section aria-labelledby="svc-basics" className={section}>
        <h2 id="svc-basics" className="font-semibold">
          {t.sectionBasics}
        </h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label className={label}>
            <span>{t.nameEn}</span>
            <input value={form.nameEn} onChange={(e) => set("nameEn", e.target.value)} maxLength={120} required className={inputClass} {...invalid("nameEn")} />
            {errorFor("nameEn")}
          </label>
          <label className={label}>
            <span>{t.nameHi}</span>
            <input value={form.nameHi} onChange={(e) => set("nameHi", e.target.value)} maxLength={120} required lang="hi" className={inputClass} {...invalid("nameHi")} />
            {errorFor("nameHi")}
          </label>
          <label className={label}>
            <span>{t.descriptionEn}</span>
            <textarea rows={3} value={form.descriptionEn} onChange={(e) => set("descriptionEn", e.target.value)} maxLength={2000} className={areaClass} {...invalid("descriptionEn")} />
            {errorFor("descriptionEn")}
          </label>
          <label className={label}>
            <span>{t.descriptionHi}</span>
            <textarea rows={3} value={form.descriptionHi} onChange={(e) => set("descriptionHi", e.target.value)} maxLength={2000} lang="hi" className={areaClass} {...invalid("descriptionHi")} />
            {errorFor("descriptionHi")}
          </label>
          <label className={label}>
            <span>{t.slug}</span>
            <input
              value={form.slug ?? ""}
              onChange={(e) => set("slug", e.target.value.toLowerCase())}
              maxLength={64}
              pattern="[a-z0-9]+(-[a-z0-9]+)*"
              autoCapitalize="none"
              className={inputClass}
              {...invalid("slug")}
            />
            <span className="block text-xs font-normal text-ink-muted">{id ? t.slugMoveHint : t.slugHint}</span>
            {errorFor("slug", slugTaken ? te.SLUG_TAKEN : t.fieldError)}
          </label>
          <label className={label}>
            <span>{t.kindLabel}</span>
            <select value={form.kind} onChange={(e) => set("kind", e.target.value as State["kind"])} className={inputClass} data-testid="svc-kind">
              <option value="repair">{t.kindRepair}</option>
              <option value="scrap">{t.kindScrap}</option>
            </select>
            <span className="block text-xs font-normal text-ink-muted">{scrap ? t.kindScrapHint : t.kindRepairHint}</span>
          </label>
          {scrap ? null : (
          <label className={label}>
            <span>{t.fee}</span>
            <input
              type="number"
              inputMode="decimal"
              min={0}
              max={100000}
              step="0.01"
              value={form.feeRupees}
              onChange={(e) => set("feeRupees", e.target.value)}
              className={inputClass}
              {...invalid("feeRupees")}
            />
            <span className="block text-xs font-normal text-ink-muted">{t.feeHint}</span>
            {errorFor("feeRupees")}
          </label>
          )}
          <label className={label}>
            <span>{t.icon}</span>
            <span className="flex items-center gap-3">
              <ServiceIcon icon={form.icon} className="size-11 shrink-0" />
              <select value={form.icon} onChange={(e) => set("icon", e.target.value)} className={inputClass}>
                {iconOptions.map((key) => (
                  <option key={key} value={key}>
                    {iconLabel(key)}
                  </option>
                ))}
              </select>
            </span>
          </label>
        </div>
      </section>

      <section aria-labelledby="svc-issues" className={section}>
        <div>
          <h2 id="svc-issues" className="font-semibold">
            {t.sectionIssues}
          </h2>
          <p className="text-sm text-ink-muted">{t.sectionIssuesHint}</p>
        </div>
        {form.commonIssues.length === 0 ? <p className="text-sm text-ink-muted">{t.noRows}</p> : null}
        <ol className="space-y-3">
          {form.commonIssues.map((row, i) => (
            <li key={row.uid} className="grid grid-cols-1 items-end gap-2 sm:grid-cols-[1fr_1fr_auto]" aria-label={fmt(t.rowName, { n: i + 1 })}>
              <label className={label}>
                <span>{t.issueEn}</span>
                <input value={row.en} onChange={(e) => setIssue(i, { en: e.target.value })} maxLength={80} className={inputClass} {...invalid(`commonIssues.${i}.en`)} />
              </label>
              <label className={label}>
                <span>{t.issueHi}</span>
                <input value={row.hi} onChange={(e) => setIssue(i, { hi: e.target.value })} maxLength={80} lang="hi" className={inputClass} {...invalid(`commonIssues.${i}.hi`)} />
              </label>
              <RowButtons
                t={t}
                first={i === 0}
                last={i === form.commonIssues.length - 1}
                onUp={() => set("commonIssues", move(form.commonIssues, i, i - 1))}
                onDown={() => set("commonIssues", move(form.commonIssues, i, i + 1))}
                onRemove={() => set("commonIssues", form.commonIssues.filter((_, n) => n !== i))}
              />
              <div className="sm:col-span-3">
                {errorFor(`commonIssues.${i}.en`)}
                {errorFor(`commonIssues.${i}.hi`)}
              </div>
            </li>
          ))}
        </ol>
        <Button
          variant="outline"
          size="sm"
          disabled={form.commonIssues.length >= 20}
          onClick={() => set("commonIssues", [...form.commonIssues, { uid: uid(), en: "", hi: "" }])}
        >
          <Plus aria-hidden="true" />
          {t.addIssue}
        </Button>
      </section>

      {scrap ? (
        <section aria-labelledby="svc-buy" className={section}>
          <div>
            <h2 id="svc-buy" className="font-semibold">
              {t.sectionBuy}
            </h2>
            <p className="text-sm text-ink-muted">{t.sectionBuyHint}</p>
          </div>
          {form.buyRates.length === 0 ? <p className="text-sm text-ink-muted">{t.noRows}</p> : null}
          {errorFor("buyRates", t.buyNeeded)}
          <ol className="space-y-3" data-testid="buy-rates-editor">
            {form.buyRates.map((row, i) => (
              <li
                key={row.uid}
                aria-label={fmt(t.rowName, { n: i + 1 })}
                className="grid grid-cols-1 items-end gap-2 rounded-md border border-border p-3 sm:grid-cols-2 lg:grid-cols-[2fr_2fr_1fr_1fr_1fr_auto]"
              >
                <label className={label}>
                  <span>{t.rateEn}</span>
                  <input value={row.en} onChange={(e) => setBuy(i, { en: e.target.value })} maxLength={80} className={inputClass} {...invalid(`buyRates.${i}.en`)} />
                </label>
                <label className={label}>
                  <span>{t.rateHi}</span>
                  <input value={row.hi} onChange={(e) => setBuy(i, { hi: e.target.value })} maxLength={80} lang="hi" className={inputClass} {...invalid(`buyRates.${i}.hi`)} />
                </label>
                <label className={label}>
                  <span>{t.unit}</span>
                  <select value={row.unit} onChange={(e) => setBuy(i, { unit: e.target.value as BuyRow["unit"] })} className={inputClass}>
                    <option value="kg">{t.units.kg}</option>
                    <option value="piece">{t.units.piece}</option>
                  </select>
                </label>
                <label className={label}>
                  <span>{t.buyRate}</span>
                  <input type="number" inputMode="decimal" min={0} step="0.01" value={row.rate} onChange={(e) => setBuy(i, { rate: e.target.value })} className={inputClass} {...invalid(`buyRates.${i}.rateRupees`)} />
                </label>
                <label className={label}>
                  <span>{t.margin}</span>
                  <input type="number" inputMode="decimal" min={0} step="0.01" value={row.margin} onChange={(e) => setBuy(i, { margin: e.target.value })} className={inputClass} {...invalid(`buyRates.${i}.marginRupees`)} />
                </label>
                <RowButtons
                  t={t}
                  first={i === 0}
                  last={i === form.buyRates.length - 1}
                  onUp={() => set("buyRates", move(form.buyRates, i, i - 1))}
                  onDown={() => set("buyRates", move(form.buyRates, i, i + 1))}
                  onRemove={() => set("buyRates", form.buyRates.filter((_, n) => n !== i))}
                />
                <div className="sm:col-span-2 lg:col-span-6">
                  {errorFor(`buyRates.${i}.en`)}
                  {errorFor(`buyRates.${i}.hi`)}
                  {errorFor(`buyRates.${i}.rateRupees`)}
                  {errorFor(`buyRates.${i}.marginRupees`)}
                </div>
              </li>
            ))}
          </ol>
          <Button
            variant="outline"
            size="sm"
            disabled={form.buyRates.length >= 30}
            onClick={() => set("buyRates", [...form.buyRates, { uid: uid(), en: "", hi: "", unit: "kg", rate: "", margin: "" }])}
          >
            <Plus aria-hidden="true" />
            {t.addBuyRate}
          </Button>
        </section>
      ) : null}

      <section aria-labelledby="svc-rates" className={cn(section, scrap && "hidden")}>
        <div>
          <h2 id="svc-rates" className="font-semibold">
            {t.sectionRates}
          </h2>
          <p className="text-sm text-ink-muted">{t.sectionRatesHint}</p>
        </div>
        {form.rateCard.length === 0 ? <p className="text-sm text-ink-muted">{t.noRows}</p> : null}
        <ol className="space-y-3" data-testid="rate-card-editor">
          {form.rateCard.map((row, i) => (
            <li
              key={row.uid}
              aria-label={fmt(t.rowName, { n: i + 1 })}
              className="grid grid-cols-1 items-end gap-2 rounded-md border border-border p-3 sm:grid-cols-2 lg:grid-cols-[2fr_2fr_1fr_1fr_1fr_auto]"
            >
              <label className={label}>
                <span>{t.rateEn}</span>
                <input value={row.en} onChange={(e) => setRate(i, { en: e.target.value })} maxLength={80} className={inputClass} {...invalid(`rateCard.${i}.en`)} />
              </label>
              <label className={label}>
                <span>{t.rateHi}</span>
                <input value={row.hi} onChange={(e) => setRate(i, { hi: e.target.value })} maxLength={80} lang="hi" className={inputClass} {...invalid(`rateCard.${i}.hi`)} />
              </label>
              <label className={label}>
                <span>{t.kind}</span>
                <select value={row.kind} onChange={(e) => setRate(i, { kind: e.target.value as RateRow["kind"] })} className={inputClass}>
                  <option value="part">{t.kinds.part}</option>
                  <option value="labour">{t.kinds.labour}</option>
                </select>
              </label>
              <label className={label}>
                <span>{t.min}</span>
                <input type="number" inputMode="decimal" min={0} step="0.01" value={row.min} onChange={(e) => setRate(i, { min: e.target.value })} className={inputClass} {...invalid(`rateCard.${i}.minRupees`)} />
              </label>
              <label className={label}>
                <span>{t.max}</span>
                <input type="number" inputMode="decimal" min={0} step="0.01" value={row.max} onChange={(e) => setRate(i, { max: e.target.value })} className={inputClass} {...invalid(`rateCard.${i}.maxRupees`)} />
              </label>
              <RowButtons
                t={t}
                first={i === 0}
                last={i === form.rateCard.length - 1}
                onUp={() => set("rateCard", move(form.rateCard, i, i - 1))}
                onDown={() => set("rateCard", move(form.rateCard, i, i + 1))}
                onRemove={() => set("rateCard", form.rateCard.filter((_, n) => n !== i))}
              />
              <div className="sm:col-span-2 lg:col-span-6">
                {errorFor(`rateCard.${i}.en`)}
                {errorFor(`rateCard.${i}.hi`)}
                {errorFor(`rateCard.${i}.minRupees`)}
                {errorFor(`rateCard.${i}.maxRupees`, num(row.max) < num(row.min) ? t.maxBelowMin : t.fieldError)}
              </div>
            </li>
          ))}
        </ol>
        <Button
          variant="outline"
          size="sm"
          disabled={form.rateCard.length >= 20}
          onClick={() => set("rateCard", [...form.rateCard, { uid: uid(), en: "", hi: "", kind: "labour", min: "", max: "" }])}
        >
          <Plus aria-hidden="true" />
          {t.addRate}
        </Button>
      </section>

      <section aria-labelledby="svc-show" className={section}>
        <h2 id="svc-show" className="font-semibold">
          {t.sectionShow}
        </h2>
        <div className="flex flex-wrap gap-x-8 gap-y-4">
          <label className="flex items-center gap-3 text-sm font-medium">
            <input type="checkbox" checked={form.isActive} onChange={(e) => set("isActive", e.target.checked)} className="size-5 accent-navy-700" />
            {t.isActive}
          </label>
          <label className="flex items-center gap-3 text-sm font-medium">
            <input type="checkbox" checked={form.isFeatured} onChange={(e) => set("isFeatured", e.target.checked)} className="size-5 accent-navy-700" />
            {t.isFeatured}
          </label>
        </div>
        {form.isFeatured ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className={label}>
              <span>{t.labelEn}</span>
              <input value={form.featuredLabelEn} onChange={(e) => set("featuredLabelEn", e.target.value)} maxLength={60} placeholder={t.labelPlaceholder} className={inputClass} {...invalid("featuredLabelEn")} />
              {errorFor("featuredLabelEn", t.labelNeeded)}
            </label>
            <label className={label}>
              <span>{t.labelHi}</span>
              <input value={form.featuredLabelHi} onChange={(e) => set("featuredLabelHi", e.target.value)} maxLength={60} lang="hi" className={inputClass} {...invalid("featuredLabelHi")} />
              {errorFor("featuredLabelHi")}
            </label>
          </div>
        ) : null}
        <label className={cn(label, "block max-w-48")}>
          <span>{t.sortOrder}</span>
          <input type="number" inputMode="numeric" min={0} max={1000} step={1} value={form.sortOrder} onChange={(e) => set("sortOrder", e.target.value)} className={inputClass} {...invalid("sortOrder")} />
          <span className="block text-xs font-normal text-ink-muted">{t.sortOrderHint}</span>
          {errorFor("sortOrder")}
        </label>
      </section>

      <div data-own-bottom-bar className="sticky bottom-0 -mx-4 flex flex-wrap items-center gap-3 border-t border-border bg-bg/95 px-4 py-3 backdrop-blur md:-mx-6 md:px-6">
        <Button type="submit" disabled={pending} aria-busy={pending}>
          {pending ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
          {pending ? t.saving : id ? t.save : t.create}
        </Button>
        {saved ? (
          <p role="status" className="flex items-center gap-2 text-sm font-semibold text-green-700">
            <CheckCircle2 aria-hidden="true" className="size-4" />
            {t.saved}
          </p>
        ) : null}
        {problem ? <FormMessage tone="error">{problem === "checkFields" ? t.checkFields : te[problem]}</FormMessage> : null}
        {id && form.isActive && form.slug ? (
          <a href={`/${locale}/services/${form.slug}`} target="_blank" rel="noreferrer" className="ml-auto inline-flex items-center gap-1 text-sm font-semibold text-navy-700 hover:underline">
            {t.viewOnSite}
            <ExternalLink aria-hidden="true" className="size-4" />
          </a>
        ) : null}
      </div>
    </form>
  );
}

function RowButtons({
  t,
  first,
  last,
  onUp,
  onDown,
  onRemove,
}: {
  t: Messages["admin"]["svc"];
  first: boolean;
  last: boolean;
  onUp: () => void;
  onDown: () => void;
  onRemove: () => void;
}) {
  const btn = "grid size-11 place-items-center rounded-[10px] text-navy-700 hover:bg-navy-50 disabled:opacity-40";
  return (
    <span className="flex gap-1">
      <button type="button" onClick={onUp} disabled={first} aria-label={t.moveUp} className={btn}>
        <ArrowUp aria-hidden="true" className="size-4" />
      </button>
      <button type="button" onClick={onDown} disabled={last} aria-label={t.moveDown} className={btn}>
        <ArrowDown aria-hidden="true" className="size-4" />
      </button>
      <button type="button" onClick={onRemove} aria-label={t.remove} className={cn(btn, "text-red-600 hover:bg-red-50")}>
        <Trash2 aria-hidden="true" className="size-4" />
      </button>
    </span>
  );
}

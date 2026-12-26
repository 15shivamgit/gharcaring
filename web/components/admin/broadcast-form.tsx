"use client";

import { useEffect, useId, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Users } from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";
import { fmt } from "@/lib/i18n/format";
import { istLocalToIso } from "@/lib/comms/broadcasts";
import { SITE_PATH } from "@/lib/notifications/catalog";
import { createBroadcastAction, estimateBroadcastAction } from "@/lib/actions/admin-comms";
import { errorText } from "@/components/admin/kit/use-runner";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/auth/form-message";

type To = "customers" | "partners";
type Texts = { titleEn: string; titleHi: string; bodyEn: string; bodyHi: string };
const LIMITS: Record<keyof Texts, number> = { titleEn: 60, titleHi: 60, bodyEn: 200, bodyHi: 200 };
const fieldClass = "w-full rounded-[10px] border border-border bg-surface px-3 py-2 text-sm text-ink focus:border-navy-700";
const tick = "flex cursor-pointer items-center gap-2 rounded-md border border-border px-3 py-2 text-sm has-checked:border-navy-700 has-checked:bg-navy-50";

/**
 * New broadcast (AC-T08, 09 §6.6): customers or partners, cities (scoped staff must pick theirs),
 * skills for partners, both languages, an optional link on our site, now or a time (India). The
 * estimate refreshes as the audience changes. The service checks everything again.
 */
export function BroadcastForm({
  base,
  cities,
  scoped,
  skills,
  t,
  te,
}: {
  /** `/<locale>/admin/communication/broadcasts`, opened after saving. */
  base: string;
  cities: string[];
  /** City-scoped staff: no "all cities". */
  scoped: boolean;
  skills: { id: string; name: string }[];
  t: Messages["admin"]["comms"];
  te: Messages["errors"];
}) {
  const hydrated = useHydrated();
  const router = useRouter();
  const id = useId();
  const [to, setTo] = useState<To>("partners");
  const [picked, setPicked] = useState<string[]>(scoped && cities.length === 1 ? cities : []);
  const [skillIds, setSkillIds] = useState<string[]>([]);
  const [texts, setTexts] = useState<Texts>({ titleEn: "", titleHi: "", bodyEn: "", bodyHi: "" });
  const [link, setLink] = useState("");
  const [later, setLater] = useState(false);
  const [at, setAt] = useState("");
  // The count and the audience it is for (a different audience = still counting).
  const [estimate, setEstimate] = useState<{ key: string; count: number | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const audience = { to, cities: picked, skills: to === "partners" ? skillIds : [] };
  const audienceKey = JSON.stringify(audience);
  const needCity = scoped && picked.length === 0;

  useEffect(() => {
    if (needCity) return;
    let live = true;
    const timer = setTimeout(async () => {
      let count: number | null = null;
      try {
        const result = await estimateBroadcastAction(JSON.parse(audienceKey));
        if (result.ok) count = result.count;
      } catch {
        // stays "pick the audience"
      }
      if (live) setEstimate({ key: audienceKey, count });
    }, 300);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [audienceKey, needCity]);
  const estimateText = needCity ? t.estimateNone : estimate?.key !== audienceKey ? t.estimating : estimate.count === null ? t.estimateNone : fmt(t.estimate, { count: estimate.count });

  const toggle = (list: string[], value: string) => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);

  // The button is disabled while it runs.
  async function submit() {
    setError(null);
    if (Object.values(texts).some((v) => !v.trim())) return setError(t.fillAll);
    if (needCity) return setError(t.citiesScoped);
    if (link.trim() && !SITE_PATH.test(link.trim())) return setError(t.badLink);
    const sendAt = later ? istLocalToIso(at) : null;
    if (later && !sendAt) return setError(t.atNeeded);
    setBusy(true);
    try {
      const result = await createBroadcastAction({ ...audience, ...texts, link: link.trim(), ...(sendAt ? { sendAt } : {}) });
      if (result.ok) {
        router.push(base);
        return;
      }
      setError(result.code === "VALIDATION" && later ? t.atNeeded : errorText(result.code, te));
    } catch {
      setError(navigator.onLine ? te.generic : te.network);
    }
    setBusy(false);
  }

  const text = (key: keyof Texts, label: string, lang: "en" | "hi", multiline: boolean) => {
    const props = {
      id: `${id}-${key}`,
      value: texts[key],
      maxLength: LIMITS[key],
      lang,
      onChange: (e: { target: { value: string } }) => setTexts((v) => ({ ...v, [key]: e.target.value })),
      className: fieldClass,
    };
    return (
      <div className="space-y-1">
        <label htmlFor={props.id} className="text-sm font-medium text-ink-muted">
          {label}
        </label>
        {multiline ? <textarea rows={3} {...props} /> : <input {...props} />}
        <p className="text-right text-xs text-ink-muted tabular-nums">{fmt(t.counter, { count: texts[key].length, max: LIMITS[key] })}</p>
      </div>
    );
  };

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]" data-testid="broadcast-form">
      <div className="space-y-5">
        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold">{t.to}</legend>
          <div className="flex flex-wrap gap-2">
            {(["partners", "customers"] as const).map((v) => (
              <label key={v} className={tick}>
                <input type="radio" name={`${id}-to`} checked={to === v} onChange={() => setTo(v)} className="size-5 accent-navy-700" />
                {v === "partners" ? t.toPartners : t.toCustomers}
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold">{t.cities}</legend>
          <p className="text-xs text-ink-muted">{scoped ? t.citiesScoped : t.citiesHint}</p>
          <div className="flex flex-wrap gap-2">
            {cities.map((c) => (
              <label key={c} className={tick}>
                <input type="checkbox" checked={picked.includes(c)} onChange={() => setPicked((p) => toggle(p, c))} className="size-5 accent-navy-700" />
                {c}
              </label>
            ))}
          </div>
        </fieldset>

        {to === "partners" && skills.length ? (
          <fieldset className="space-y-2">
            <legend className="text-sm font-semibold">{t.skills}</legend>
            <p className="text-xs text-ink-muted">{t.skillsHint}</p>
            <div className="flex flex-wrap gap-2">
              {skills.map((s) => (
                <label key={s.id} className={tick}>
                  <input type="checkbox" checked={skillIds.includes(s.id)} onChange={() => setSkillIds((p) => toggle(p, s.id))} className="size-5 accent-navy-700" />
                  {s.name}
                </label>
              ))}
            </div>
          </fieldset>
        ) : null}

        <div className="grid gap-4 md:grid-cols-2">
          <fieldset className="space-y-2 rounded-(--radius-lg) border border-border bg-surface p-4">
            <legend className="px-1 text-sm font-semibold">{t.english}</legend>
            {text("titleEn", t.titleLabel, "en", false)}
            {text("bodyEn", t.bodyLabel, "en", true)}
          </fieldset>
          <fieldset className="space-y-2 rounded-(--radius-lg) border border-border bg-surface p-4">
            <legend className="px-1 text-sm font-semibold">{t.hindi}</legend>
            {text("titleHi", t.titleLabel, "hi", false)}
            {text("bodyHi", t.bodyLabel, "hi", true)}
          </fieldset>
        </div>

        <div className="space-y-1">
          <label htmlFor={`${id}-link`} className="text-sm font-semibold">
            {t.link}
          </label>
          <input id={`${id}-link`} value={link} maxLength={200} placeholder="/app" onChange={(e) => setLink(e.target.value)} className={fieldClass} />
          <p className="text-xs text-ink-muted">{t.linkHint}</p>
        </div>

        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold">{t.when}</legend>
          <div className="flex flex-wrap gap-2">
            <label className={tick}>
              <input type="radio" name={`${id}-when`} checked={!later} onChange={() => setLater(false)} className="size-5 accent-navy-700" />
              {t.now}
            </label>
            <label className={tick}>
              <input type="radio" name={`${id}-when`} checked={later} onChange={() => setLater(true)} className="size-5 accent-navy-700" />
              {t.later}
            </label>
          </div>
          {later ? (
            <div className="space-y-1">
              <label htmlFor={`${id}-at`} className="text-sm font-medium text-ink-muted">
                {t.at}
              </label>
              <input id={`${id}-at`} type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} className={`${fieldClass} h-11 max-w-xs`} />
              <p className="text-xs text-ink-muted">{t.atHint}</p>
            </div>
          ) : null}
        </fieldset>

        <p className="flex items-center gap-2 text-sm font-semibold text-navy-700" role="status" data-testid="broadcast-estimate">
          <Users aria-hidden="true" className="size-4" />
          {estimateText}
        </p>
        <p className="text-xs text-ink-muted">{t.limitHint}</p>

        {error ? <FormMessage tone="error">{error}</FormMessage> : null}
        <Button onClick={submit} disabled={!hydrated || busy}>
          {busy ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
          {busy ? t.sendingNow : later ? t.schedule : t.send}
        </Button>
      </div>

      <aside className="space-y-3 lg:sticky lg:top-20 lg:self-start" aria-label={t.preview}>
        <h2 className="font-semibold">{t.preview}</h2>
        {(["en", "hi"] as const).map((lang) => (
          <div key={lang} lang={lang} className="space-y-1 rounded-(--radius-lg) bg-navy-900 p-3 text-white">
            <p className="text-xs text-white/80">GharCare · {lang === "en" ? t.english : t.hindi}</p>
            <p className="text-sm font-semibold wrap-break-word">{lang === "en" ? texts.titleEn : texts.titleHi}</p>
            <p className="text-sm wrap-break-word text-white">{lang === "en" ? texts.bodyEn : texts.bodyHi}</p>
          </div>
        ))}
      </aside>
    </div>
  );
}

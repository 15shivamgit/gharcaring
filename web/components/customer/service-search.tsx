"use client";

import { useId, useState } from "react";
import { Search, X } from "lucide-react";
import { fmt } from "@/lib/i18n/format";

/** Lower case, single spaces: "  AC  repair" and "ac repair" match the same services. */
const normalise = (raw: string) => raw.trim().toLowerCase().replace(/\s+/g, " ");

/**
 * The search box on the customer home (08 §1.3): hides the service cards in `#{target}` whose
 * `data-search` text (names, descriptions and common issues in both languages) doesn't contain
 * what was typed. The cards are server-rendered, so this only toggles their `hidden` attribute.
 */
export function ServiceSearch({
  target,
  t,
}: {
  target: string;
  t: { label: string; placeholder: string; noResults: string; clear: string };
}) {
  const id = useId();
  const [query, setQuery] = useState("");
  const [none, setNone] = useState(false);

  function search(value: string) {
    setQuery(value);
    const q = normalise(value);
    const cards = document.getElementById(target)?.querySelectorAll<HTMLElement>("[data-search]") ?? [];
    let shown = 0;
    for (const card of cards) {
      const hit = !q || (card.dataset.search ?? "").includes(q);
      card.hidden = !hit;
      if (hit) shown += 1;
    }
    setNone(q !== "" && cards.length > 0 && shown === 0);
  }

  return (
    <div className="space-y-2">
      <label htmlFor={id} className="sr-only">
        {t.label}
      </label>
      <div className="flex h-11 items-center gap-2 rounded-(--radius-md) border border-border bg-bg px-3 focus-within:border-navy-700">
        <Search aria-hidden="true" className="size-5 shrink-0 text-ink-muted" />
        <input
          id={id}
          type="search"
          value={query}
          onChange={(e) => search(e.target.value)}
          placeholder={t.placeholder}
          aria-controls={target}
          autoComplete="off"
          className="h-full w-full min-w-0 bg-transparent text-base outline-none placeholder:text-ink-subtle [&::-webkit-search-cancel-button]:hidden"
        />
        {query ? (
          <button type="button" onClick={() => search("")} className="-mr-1 grid size-9 shrink-0 place-items-center rounded-full text-ink-muted hover:bg-navy-50">
            <X aria-hidden="true" className="size-4" />
            <span className="sr-only">{t.clear}</span>
          </button>
        ) : null}
      </div>
      <p role="status" className="text-sm text-ink-muted empty:hidden">
        {none ? fmt(t.noResults, { query: query.trim() }) : ""}
      </p>
    </div>
  );
}

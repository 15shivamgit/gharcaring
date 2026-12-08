"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { useRouter } from "next/navigation";
import { Search } from "lucide-react";
import type { AdminSearchResult } from "@/lib/data/admin-search";
import type { DeniedResult } from "@/lib/auth/admin-action";
import type { BookingStatus } from "@/lib/db/schema/enums";
import type { Messages } from "@/lib/i18n/messages";
import { Sheet } from "@/components/ui/sheet";
import { cn } from "@/lib/utils/cn";
import { useHydrated } from "@/lib/hooks/use-hydrated";

/*
 * The admin command palette and keyboard shortcuts (AC-T02, 09 §5).
 *   Ctrl/⌘+K   open the palette: this role's pages, plus bookings (code), customers and partners
 *              (name or last 4+ phone digits) from the server. A customer opens their profile.
 *   g d / g b  dashboard / bookings · n new phone booking · / the page's search box · ? this list
 * Single-key shortcuts are ignored while typing in a field or while a dialog is open.
 */

export type PaletteLink = { label: string; href: string };
type Item = { id: string; group: "pages" | "bookings" | "customers" | "partners"; label: string; detail?: string; href: string };
type Results = { query: string; state: "loading" | "done" | "error"; data?: AdminSearchResult };

const DEBOUNCE_MS = 200;
const G_WINDOW_MS = 1500;
const GROUPS = ["pages", "bookings", "customers", "partners"] as const;

function isTyping(target: EventTarget | null) {
  const el = target as HTMLElement | null;
  return Boolean(el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName)));
}

export function CommandCenter({
  locale,
  pages,
  links,
  search,
  labels,
  statusLabels,
}: {
  locale: string;
  /** The sidebar pages this staff member can open. */
  pages: PaletteLink[];
  links: { dashboard: string; bookings?: string; newBooking?: string };
  search: (query: string) => Promise<AdminSearchResult | DeniedResult>;
  labels: Messages["admin"]["kit"];
  statusLabels: Record<BookingStatus, string>;
}) {
  const router = useRouter();
  // The shortcuts work once this has hydrated; `data-ready` says so (tests wait for it).
  const hydrated = useHydrated();
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [help, setHelp] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [results, setResults] = useState<Results | null>(null);
  const gPressed = useRef(0);
  const latest = useRef("");

  const q = query.trim();
  const searching = q.length >= 2;

  function openPalette() {
    setQuery("");
    setActive(0);
    setHelp(false);
    setOpen(true);
  }

  function go(href: string) {
    setOpen(false);
    setHelp(false);
    router.push(href);
  }

  // Server search, debounced; an older answer never replaces a newer one.
  useEffect(() => {
    latest.current = q;
    if (!open || q.length < 2) return;
    const timer = setTimeout(async () => {
      setResults({ query: q, state: "loading" });
      try {
        const data = await search(q);
        if (latest.current !== q) return;
        setResults("bookings" in data ? { query: q, state: "done", data } : { query: q, state: "error" });
      } catch {
        if (latest.current === q) setResults({ query: q, state: "error" });
      }
    }, DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [q, open, search]);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  // Global shortcuts.
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (open) setOpen(false);
        else openPalette();
        return;
      }
      if (event.ctrlKey || event.metaKey || event.altKey || isTyping(event.target) || document.querySelector("dialog[open]")) return;
      const now = Date.now();
      if (now - gPressed.current < G_WINDOW_MS && (event.key === "d" || event.key === "b")) {
        gPressed.current = 0;
        const href = event.key === "d" ? links.dashboard : links.bookings;
        if (href) go(href);
        return;
      }
      gPressed.current = event.key === "g" ? now : 0;
      if (event.key === "?") {
        setHelp(true);
      } else if (event.key === "/") {
        event.preventDefault();
        const box = document.querySelector<HTMLInputElement>("[data-admin-search]");
        if (box) box.focus();
        else openPalette();
      } else if (event.key === "n" && links.newBooking) {
        go(links.newBooking);
      }
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });

  const lower = q.toLowerCase();
  const data = searching && results?.query === q ? results.data : undefined;
  const items: Item[] = [
    ...pages.filter((p) => !lower || p.label.toLowerCase().includes(lower)).map((p) => ({ id: `page-${p.href}`, group: "pages" as const, label: p.label, href: p.href })),
    ...(data?.bookings ?? []).map((b) => ({
      id: `booking-${b.id}`,
      group: "bookings" as const,
      label: b.code,
      detail: [locale === "hi" ? b.nameHi : b.nameEn, b.city, statusLabels[b.status]].filter(Boolean).join(" · "),
      href: `/${locale}/admin/bookings/${b.id}`,
    })),
    ...(data?.customers ?? []).map((c) => ({
      id: `customer-${c.id}`,
      group: "customers" as const,
      label: c.name ?? c.phone,
      detail: `${c.phone} · ${labels.customerBookings}`,
      href: `/${locale}/admin/customers/${c.id}`,
    })),
    ...(data?.partners ?? []).map((p) => ({
      id: `partner-${p.id}`,
      group: "partners" as const,
      label: p.name ?? p.phone,
      detail: [p.phone, p.city].filter(Boolean).join(" · "),
      href: `/${locale}/admin/partners/${p.id}`,
    })),
  ];
  const current = Math.min(active, Math.max(items.length - 1, 0));

  function onInputKey(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (items.length) setActive((current + (event.key === "ArrowDown" ? 1 : items.length - 1)) % items.length);
    } else if (event.key === "Enter" && items[current]) {
      event.preventDefault();
      go(items[current].href);
    }
  }

  const status = !searching
    ? labels.typeMore
    : results?.query !== q || results.state === "loading"
      ? labels.searching
      : results.state === "error"
        ? labels.searchFailed
        : items.length === 0
          ? labels.noResults
          : null;

  const shortcutRows: [string[], string][] = [
    [["Ctrl+K"], labels.shortcuts.palette],
    [["g", "d"], labels.shortcuts.dashboard],
    ...(links.bookings ? [[["g", "b"], labels.shortcuts.bookings] as [string[], string]] : []),
    ...(links.newBooking ? [[["n"], labels.shortcuts.newBooking] as [string[], string]] : []),
    [["/"], labels.shortcuts.focusSearch],
    [["?"], labels.shortcuts.help],
  ];

  return (
    <>
      <button
        type="button"
        onClick={openPalette}
        className="inline-flex h-10 items-center gap-2 rounded-[10px] border border-border bg-surface px-3 text-sm text-ink-muted hover:bg-navy-50"
        data-testid="palette-open"
        data-ready={hydrated || undefined}
      >
        <Search aria-hidden="true" className="size-4" />
        <span className="sr-only sm:not-sr-only">{labels.search}</span>
        <kbd className="hidden rounded border border-border px-1.5 text-xs font-semibold sm:inline">Ctrl K</kbd>
      </button>

      <Sheet open={open} onClose={() => setOpen(false)} title={labels.searchTitle} closeLabel={labels.close} className="sm:max-w-xl">
        <input
          ref={inputRef}
          type="search"
          role="combobox"
          aria-label={labels.searchLabel}
          placeholder={labels.searchLabel}
          aria-expanded={items.length > 0}
          aria-controls={listId}
          aria-activedescendant={items[current] ? `${listId}-${current}` : undefined}
          autoComplete="off"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
          }}
          onKeyDown={onInputKey}
          className="h-12 w-full rounded-[10px] border border-border bg-surface px-3 text-base text-ink focus:border-navy-700 focus:outline-none"
        />
        {status ? (
          <p role="status" className="text-sm text-ink-muted">
            {status}
          </p>
        ) : null}
        <div id={listId} role="listbox" aria-label={labels.searchTitle} className="max-h-[50dvh] space-y-3 overflow-y-auto">
          {GROUPS.map((group) => {
            const inGroup = items.map((item, index) => ({ item, index })).filter(({ item }) => item.group === group);
            if (inGroup.length === 0) return null;
            return (
              <div key={group} role="group" aria-label={labels[group]}>
                <p className="px-2 pb-1 text-xs font-semibold tracking-wide text-ink-subtle uppercase" aria-hidden="true">
                  {labels[group]}
                </p>
                {inGroup.map(({ item, index }) => (
                  <div
                    key={item.id}
                    id={`${listId}-${index}`}
                    role="option"
                    aria-selected={index === current}
                    onMouseMove={() => setActive(index)}
                    onClick={() => go(item.href)}
                    className={cn("cursor-pointer rounded-md px-2 py-2", index === current ? "bg-navy-50" : "hover:bg-navy-50/60")}
                  >
                    <span className="block text-sm font-semibold text-ink">{item.label}</span>
                    {item.detail ? <span className="block text-xs text-ink-muted">{item.detail}</span> : null}
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      </Sheet>

      <Sheet open={help} onClose={() => setHelp(false)} title={labels.shortcutsTitle} closeLabel={labels.close}>
        <dl className="space-y-2 text-sm" data-testid="shortcut-list">
          {shortcutRows.map(([keys, text]) => (
            <div key={text} className="flex items-center justify-between gap-3">
              <dt className="flex items-center gap-1">
                {keys.map((key, i) => (
                  <span key={key} className="flex items-center gap-1">
                    {i > 0 ? <span className="text-xs text-ink-subtle">{labels.then}</span> : null}
                    <kbd className="rounded border border-border bg-navy-50 px-1.5 py-0.5 text-xs font-semibold">{key}</kbd>
                  </span>
                ))}
              </dt>
              <dd className="text-ink-muted">{text}</dd>
            </div>
          ))}
        </dl>
      </Sheet>
    </>
  );
}

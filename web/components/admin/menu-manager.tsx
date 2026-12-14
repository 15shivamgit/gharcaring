"use client";

import { useState, useTransition } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";
import {
  isAutoType,
  MENU_CHILDREN_MAX,
  MENU_ITEMS_MAX,
  MENU_KEYS,
  MENU_LABEL_MAX,
  MENU_TITLE_MAX,
  menuAllowsAuto,
  menuAllowsChildren,
  menuHasTitle,
  type MenuContent,
  type MenuItem,
  type MenuItemType,
  type MenuKey,
} from "@/lib/cms/menus";
import { isBannerLink } from "@/lib/cms/banners";
import { discardMenuDraftAction, publishMenuAction, saveMenuDraftAction } from "@/lib/actions/admin-menus";
import { errorText } from "@/components/admin/kit/use-runner";
import { SortableList } from "@/components/admin/kit/sortable-list";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils/cn";

/*
 * Website → Menus (AC-T19, 09 §7.10 "How AC-T19 builds it"): the header and footer menus. Each
 * menu is edited here as a whole (titles, items in order, the header's sub-items), saved as a
 * draft or published (checked on the server first: every visible link must work).
 */

type T = Messages["admin"]["menus"];
type Errors = Messages["errors"];

export type MenuState = "default" | "changed" | "published";
export type AdminMenuView = { key: MenuKey; content: MenuContent; state: MenuState; updatedAt: string | null };
export type PageOption = { slug: string; titleEn: string; titleHi: string; live: boolean };
export type ServiceOption = { slug: string; nameEn: string; nameHi: string };

type Notice = { tone: "error" | "success"; text: string; fields?: string[] };
type Form = Omit<MenuItem, "children"> & { parent: string };
type Result = { ok: true; value: { updatedAt: string | null } } | { ok: false; code: string; detail?: string };

const fieldClass = "w-full rounded-[10px] border border-border bg-surface px-3 py-2 text-sm text-ink focus:border-navy-700 focus:outline-none aria-invalid:border-red-600";
const STATE_CHIP: Record<MenuState, string> = {
  default: "bg-bg text-ink-muted",
  changed: "bg-amber-100 text-amber-800",
  published: "bg-green-50 text-green-700",
};

const newId = () => crypto.randomUUID();

/** Every item of a menu, sub-items included. */
const flat = (items: MenuItem[]) => items.flatMap((i) => [i, ...(i.children ?? [])]);

/** An item's name in lists and problems: its label, else what it links to. */
export function itemName(item: MenuItem, t: T): string {
  if (item.type === "auto_services") return t.autoServices;
  if (item.type === "auto_cities") return t.autoCities;
  return item.labelEn || item.labelHi || item.target || t.untitled;
}

/** "titleHi" → "Title · हिंदी"; "<id>:page" → "Careers: the page isn't published". */
export function menuProblemLabel(code: string, items: MenuItem[], t: T): string {
  if (code === "titleEn") return `${t.titleLabel} · ${t.english}`;
  if (code === "titleHi") return `${t.titleLabel} · ${t.hindi}`;
  const [id, problem] = code.split(":") as [string, keyof T["problems"] | undefined];
  const item = flat(items).find((i) => i.id === id);
  const text = problem && problem in t.problems ? t.problems[problem] : code;
  return item ? `${itemName(item, t)}: ${text}` : text;
}

export function MenuManager({
  menus,
  defaults,
  pages,
  services,
  canPublish,
  t,
  te,
}: {
  menus: AdminMenuView[];
  defaults: Record<MenuKey, MenuContent>;
  pages: PageOption[];
  services: ServiceOption[];
  canPublish: boolean;
  t: T;
  te: Errors;
}) {
  const [key, setKey] = useState<MenuKey>("header");
  const [seen, setSeen] = useState(menus);
  const [work, setWork] = useState(() => Object.fromEntries(menus.map((m) => [m.key, m.content])) as Record<MenuKey, MenuContent>);
  const [loaded, setLoaded] = useState(() => Object.fromEntries(menus.map((m) => [m.key, m.updatedAt])) as Record<MenuKey, string | null>);
  const [dirty, setDirty] = useState<ReadonlySet<MenuKey>>(new Set());
  const [form, setForm] = useState<Form | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [pending, startTransition] = useTransition();
  // A refresh after a save brings new props: menus without unsaved edits follow them.
  if (seen !== menus) {
    setSeen(menus);
    setWork((w) => Object.fromEntries(menus.map((m) => [m.key, dirty.has(m.key) ? w[m.key] : m.content])) as Record<MenuKey, MenuContent>);
    setLoaded((l) => Object.fromEntries(menus.map((m) => [m.key, dirty.has(m.key) ? l[m.key] : m.updatedAt])) as Record<MenuKey, string | null>);
  }

  const menu = work[key];
  const state = menus.find((m) => m.key === key)!.state;
  const change = (next: MenuContent) => {
    setWork((w) => ({ ...w, [key]: next }));
    setDirty((d) => new Set(d).add(key));
    setNotice(null);
  };
  const setItems = (items: MenuItem[]) => change({ ...menu, items });

  function act(work: () => Promise<Result>, done: string) {
    setNotice(null);
    startTransition(async () => {
      try {
        const result = await work();
        if (result.ok) {
          setLoaded((l) => ({ ...l, [key]: result.value.updatedAt }));
          setDirty((d) => {
            const next = new Set(d);
            next.delete(key);
            return next;
          });
          setNotice({ tone: "success", text: done });
          return;
        }
        if (result.code === "CONTENT_INCOMPLETE" && result.detail) {
          setNotice({ tone: "error", text: t.incomplete, fields: result.detail.split(",").map((c) => menuProblemLabel(c, menu.items, t)) });
        } else {
          setNotice({ tone: "error", text: errorText(result.code, te) });
        }
      } catch {
        setNotice({ tone: "error", text: navigator.onLine ? te.generic : te.network });
      }
    });
  }

  const input = () => ({ key, content: menu, loaded: loaded[key] });

  function openForm(item: MenuItem | null, parent = "") {
    setNotice(null);
    setForm(item ? { ...item, parent } : { id: newId(), type: "page", target: "", labelEn: "", labelHi: "", visible: true, newTab: false, badge: false, parent });
  }

  /** Puts the form's item back where it was, or at the end of the list it now belongs to. */
  function saveForm(form: Form) {
    const { parent, ...fields } = form;
    const item: MenuItem = isAutoType(fields.type) ? { ...fields, target: "", labelEn: "", labelHi: "" } : fields;
    const existing = flat(menu.items).find((i) => i.id === item.id);
    const oldParent = menu.items.find((i) => i.children?.some((c) => c.id === item.id))?.id ?? "";
    if (existing && oldParent === parent) {
      setItems(
        menu.items.map((i) =>
          i.id === item.id ? (i.children ? { ...item, children: i.children } : item) : i.children ? { ...i, children: i.children.map((c) => (c.id === item.id ? item : c)) } : i,
        ),
      );
    } else {
      // New, or moved to another list (an item with sub-items stays at the top: the form offers nothing else).
      const rest = without(item.id);
      setItems(parent ? rest.map((i) => (i.id === parent ? { ...i, children: [...(i.children ?? []), item] } : i)) : [...rest, item]);
    }
    setForm(null);
  }

  const without = (id: string) => menu.items.filter((i) => i.id !== id).map((i) => (i.children ? { ...i, children: i.children.filter((c) => c.id !== id) } : i));
  const remove = (id: string) => setItems(without(id));
  const setChildren = (parent: string, list: MenuItem[]) => setItems(menu.items.map((i) => (i.id === parent ? { ...i, children: list } : i)));

  const status = notice ? (
    <div role={notice.tone === "error" ? "alert" : "status"} className={cn("rounded-md p-3 text-sm", notice.tone === "error" ? "bg-red-50 text-red-600" : "bg-green-50 text-green-700")}>
      <p className="font-semibold">{notice.text}</p>
      {notice.fields ? (
        <ul className="mt-1 list-disc ps-5" data-testid="menu-problems">
          {notice.fields.map((f) => (
            <li key={f}>{f}</li>
          ))}
        </ul>
      ) : null}
    </div>
  ) : null;

  const target = (item: MenuItem) => {
    if (item.type === "page") {
      const page = pages.find((p) => p.slug === item.target);
      return `${t.types.page}: /${item.target}${page && !page.live ? ` ${t.notLive}` : ""}`;
    }
    if (item.type === "service") return `${t.types.service}: /services/${item.target}`;
    if (item.type === "url") return `${t.types.url}: ${item.target}`;
    return t.types[item.type];
  };

  const row = (item: MenuItem, parent: string) => (
    <div className="flex flex-wrap items-center gap-2" data-testid={`menu-item-${item.id}`}>
      <div className="min-w-0 flex-1">
        <p className={cn("font-semibold", !item.visible && "text-ink-muted line-through")}>{itemName(item, t)}</p>
        <p className="flex flex-wrap gap-1 text-xs text-ink-muted">
          <span>{target(item)}</span>
          {!item.visible ? <span className="rounded-full bg-bg px-2 font-semibold">{t.hiddenChip}</span> : null}
          {item.newTab ? <span className="rounded-full bg-blue-50 px-2 font-semibold text-blue-600">{t.newTabChip}</span> : null}
          {item.badge ? <span className="rounded-full bg-orange-50 px-2 font-semibold text-orange-700">{t.badgeChip}</span> : null}
        </p>
      </div>
      <Button variant="outline" size="sm" aria-label={`${t.edit}: ${itemName(item, t)}`} onClick={() => openForm(item, parent)} disabled={pending}>
        <Pencil aria-hidden="true" />
        {t.edit}
      </Button>
      <Button variant="ghost" size="sm" className="text-red-600" aria-label={`${t.delete}: ${itemName(item, t)}`} onClick={() => remove(item.id)} disabled={pending}>
        <Trash2 aria-hidden="true" />
      </Button>
    </div>
  );

  const list = (items: MenuItem[], onReorder: (items: MenuItem[]) => void, label: string, parent: string) => (
    <SortableList
      items={items}
      getId={(i) => i.id}
      label={label}
      disabled={pending}
      onReorder={onReorder}
      moveUpLabel={(i) => `${t.moveUp}: ${itemName(i, t)}`}
      moveDownLabel={(i) => `${t.moveDown}: ${itemName(i, t)}`}
      renderItem={(i) => (
        <div className="space-y-2">
          {row(i, parent)}
          {!parent && i.children?.length ? (
            <div className="ms-4 border-s-2 border-border ps-3">{list(i.children, (next) => setChildren(i.id, next), `${t.subItemsOf} ${itemName(i, t)}`, i.id)}</div>
          ) : null}
        </div>
      )}
    />
  );

  const types = (["page", "service", "url", "auto_services", "auto_cities"] as const).filter((x) => !isAutoType(x) || (menuAllowsAuto(key) && !form?.parent));
  /** A page or service chosen: empty labels take its title or name. */
  const labelsFrom = (form: Form, type: "page" | "service", value: string) => {
    const page = pages.find((p) => p.slug === value);
    const service = services.find((x) => x.slug === value);
    const from = type === "page" ? page && { en: page.titleEn, hi: page.titleHi } : service && { en: service.nameEn, hi: service.nameHi };
    setForm({ ...form, target: value, labelEn: form.labelEn || (from?.en ?? "").slice(0, MENU_LABEL_MAX), labelHi: form.labelHi || (from?.hi ?? "").slice(0, MENU_LABEL_MAX) });
  };
  const linkBad = form?.type === "url" && form.target.trim() !== "" && !isBannerLink(form.target.trim());
  const parents = menu.items.filter((i) => i.id !== form?.id && !isAutoType(i.type));
  const fullList = form && !flat(menu.items).some((i) => i.id === form.id) && (form.parent ? (menu.items.find((i) => i.id === form.parent)?.children?.length ?? 0) >= MENU_CHILDREN_MAX : menu.items.length >= MENU_ITEMS_MAX);

  return (
    <div className="space-y-4">
      <nav aria-label={t.menusLabel} className="flex flex-wrap gap-2">
        {MENU_KEYS.map((k) => {
          const s = menus.find((m) => m.key === k)!.state;
          return (
            <button
              key={k}
              type="button"
              aria-pressed={k === key}
              onClick={() => {
                setKey(k);
                setForm(null);
                setNotice(null);
              }}
              className={cn("rounded-(--radius-lg) border px-3 py-2 text-start text-sm", k === key ? "border-navy-700 bg-navy-50" : "border-border bg-surface hover:bg-navy-50")}
            >
              <span className="block font-semibold">{t.names[k]}</span>
              <span className={cn("mt-1 inline-block rounded-full px-2 py-0.5 text-xs font-semibold", STATE_CHIP[dirty.has(k) ? "changed" : s])}>
                {dirty.has(k) ? t.unsaved : t.states[s]}
              </span>
            </button>
          );
        })}
      </nav>

      <section aria-labelledby="menu-editing" className="space-y-4 rounded-(--radius-lg) border border-border bg-surface p-5" data-testid="menu-editor">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="menu-editing" className="text-lg font-semibold">
            {t.names[key]}
          </h2>
          <span className={cn("rounded-full px-2 py-0.5 text-xs font-semibold", STATE_CHIP[state])}>{t.states[state]}</span>
        </div>
        <p className="text-sm text-ink-muted">{t.hints[key]}</p>

        {menuHasTitle(key) ? (
          <div className="grid gap-4 md:grid-cols-2">
            {(["En", "Hi"] as const).map((L) => (
              <label key={L} className="space-y-1 text-sm">
                <span className="block font-semibold">
                  {t.titleLabel} · {L === "En" ? t.english : t.hindi}
                </span>
                <input lang={L.toLowerCase()} value={menu[`title${L}`]} maxLength={MENU_TITLE_MAX} onChange={(e) => change({ ...menu, [`title${L}`]: e.target.value })} className={fieldClass} />
              </label>
            ))}
          </div>
        ) : null}

        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-semibold">{t.items}</h3>
            <Button size="sm" variant="outline" onClick={() => openForm(null)} disabled={pending || menu.items.length >= MENU_ITEMS_MAX}>
              <Plus aria-hidden="true" />
              {t.addItem}
            </Button>
          </div>
          {menu.items.length === 0 ? <p className="rounded-md bg-bg p-4 text-sm text-ink-muted">{t.empty}</p> : list(menu.items, setItems, t.itemsLabel, "")}
          <p className="text-xs text-ink-muted">{t.orderHint}</p>
        </div>

        {form ? (
          <div className="space-y-3 rounded-(--radius-lg) border border-navy-700 p-4" data-testid="menu-item-form" role="group" aria-labelledby="menu-item-form-title">
            <h3 id="menu-item-form-title" className="font-semibold">
              {flat(menu.items).some((i) => i.id === form.id) ? t.editItem : t.newItem}
            </h3>
            <div className="grid gap-3 md:grid-cols-2">
              {menuAllowsChildren(key) ? (
                <label className="space-y-1 text-sm">
                  <span className="block font-semibold">{t.under}</span>
                  <select value={form.parent} onChange={(e) => setForm({ ...form, parent: e.target.value })} className={fieldClass}>
                    <option value="">{t.topLevel}</option>
                    {flat(menu.items).find((i) => i.id === form.id)?.children?.length
                      ? null
                      : parents.map((p) => (
                          <option key={p.id} value={p.id}>
                            {itemName(p, t)}
                          </option>
                        ))}
                  </select>
                </label>
              ) : null}
              <label className="space-y-1 text-sm">
                <span className="block font-semibold">{t.type}</span>
                <select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value as MenuItemType, target: "" })} className={fieldClass}>
                  {types.map((x) => (
                    <option key={x} value={x}>
                      {t.types[x]}
                    </option>
                  ))}
                </select>
              </label>
              {form.type === "page" ? (
                <label className="space-y-1 text-sm">
                  <span className="block font-semibold">{t.page}</span>
                  <select value={form.target} onChange={(e) => labelsFrom(form, "page", e.target.value)} className={fieldClass}>
                    <option value="">{t.choosePage}</option>
                    {pages.map((p) => (
                      <option key={p.slug} value={p.slug}>
                        {p.titleEn || p.slug} · /{p.slug}
                        {p.live ? "" : ` ${t.notLive}`}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
              {form.type === "service" ? (
                <label className="space-y-1 text-sm">
                  <span className="block font-semibold">{t.service}</span>
                  <select value={form.target} onChange={(e) => labelsFrom(form, "service", e.target.value)} className={fieldClass}>
                    <option value="">{t.chooseService}</option>
                    {services.map((s) => (
                      <option key={s.slug} value={s.slug}>
                        {s.nameEn}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
              {form.type === "url" ? (
                <div className="space-y-1 text-sm">
                  <label htmlFor="menu-link" className="block font-semibold">
                    {t.link}
                  </label>
                  <input
                    id="menu-link"
                    value={form.target}
                    placeholder="/track"
                    aria-invalid={linkBad || undefined}
                    aria-describedby="menu-link-hint"
                    onChange={(e) => setForm({ ...form, target: e.target.value })}
                    className={fieldClass}
                  />
                  <p id="menu-link-hint" className={cn("text-xs", linkBad ? "text-red-600" : "text-ink-muted")}>
                    {linkBad ? t.linkInvalid : t.linkHint}
                  </p>
                </div>
              ) : null}
            </div>
            {isAutoType(form.type) ? (
              <p className="text-sm text-ink-muted">{form.type === "auto_services" ? t.autoServicesHint : t.autoCitiesHint}</p>
            ) : (
              <div className="grid gap-3 md:grid-cols-2">
                {(["En", "Hi"] as const).map((L) => (
                  <label key={L} className="space-y-1 text-sm">
                    <span className="block font-semibold">
                      {t.label} · {L === "En" ? t.english : t.hindi}
                    </span>
                    <input lang={L.toLowerCase()} value={form[`label${L}`]} maxLength={MENU_LABEL_MAX} onChange={(e) => setForm({ ...form, [`label${L}`]: e.target.value })} className={fieldClass} />
                  </label>
                ))}
              </div>
            )}
            <div className="flex flex-wrap gap-4 text-sm">
              {(
                [
                  ["visible", t.visible],
                  ["newTab", t.newTab],
                  ["badge", t.badge],
                ] as const
              ).map(([field, text]) => (
                <label key={field} className="flex items-center gap-2">
                  <input type="checkbox" checked={form[field]} onChange={(e) => setForm({ ...form, [field]: e.target.checked })} className="size-4 accent-navy-700" />
                  {text}
                </label>
              ))}
            </div>
            {fullList ? <p className="text-sm text-red-600">{t.full}</p> : null}
            <div className="flex gap-2">
              <Button type="button" size="sm" onClick={() => saveForm(form)} disabled={linkBad || Boolean(fullList)}>
                {t.doneItem}
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setForm(null)}>
                {t.cancel}
              </Button>
            </div>
          </div>
        ) : null}

        {status}
        <div className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
          <Button onClick={() => act(() => saveMenuDraftAction(input()), t.saved)} disabled={pending || Boolean(form)}>
            {pending ? t.saving : t.saveDraft}
          </Button>
          <Button variant="cta" onClick={() => act(() => publishMenuAction(input()), t.published)} disabled={pending || Boolean(form) || !canPublish}>
            {t.publish}
          </Button>
          <Button
            variant="ghost"
            onClick={() => {
              setDirty((d) => {
                const next = new Set(d);
                next.delete(key);
                return next;
              });
              act(() => discardMenuDraftAction({ key, loaded: loaded[key] }), t.discarded);
            }}
            disabled={pending || state !== "changed"}
          >
            {t.discard}
          </Button>
          <Button variant="ghost" onClick={() => change(structuredClone(defaults[key]))} disabled={pending}>
            {t.useDefault}
          </Button>
          {canPublish ? null : <p className="w-full text-xs text-ink-muted">{t.noPublish}</p>}
          {form ? <p className="w-full text-xs text-ink-muted">{t.finishItem}</p> : null}
        </div>
      </section>
    </div>
  );
}

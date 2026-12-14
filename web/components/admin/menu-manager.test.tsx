import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import en from "@/messages/en.json";
import hi from "@/messages/hi.json";
import type { Messages } from "@/lib/i18n/messages";
import { MENU_KEYS, menuDefault, type MenuContent, type MenuItem, type MenuKey } from "@/lib/cms/menus";
import { itemName, MenuManager, menuProblemLabel, type AdminMenuView } from "./menu-manager";

// AC-T19 (09 §7.10 "How AC-T19 builds it"): Website → Menus.

type Result = { ok: true; value: { updatedAt: string | null } } | { ok: false; code: string; detail?: string };
const actions = vi.hoisted(() => ({
  saveMenuDraftAction: vi.fn(async (..._args: unknown[]): Promise<Result> => ({ ok: true, value: { updatedAt: "2026-12-14T06:00:00.000Z" } })),
  publishMenuAction: vi.fn(async (..._args: unknown[]): Promise<Result> => ({ ok: true, value: { updatedAt: "2026-12-14T06:01:00.000Z" } })),
  discardMenuDraftAction: vi.fn(async (..._args: unknown[]): Promise<Result> => ({ ok: true, value: { updatedAt: "2026-12-14T06:02:00.000Z" } })),
}));
vi.mock("@/lib/actions/admin-menus", () => actions);

const t = en.admin.menus;
const m = (x: unknown) => x as Messages;
const defaults = Object.fromEntries(MENU_KEYS.map((k) => [k, menuDefault(k, m(en), m(hi))])) as Record<MenuKey, MenuContent>;
const pages = [
  { slug: "about", titleEn: "About us", titleHi: "हमारे बारे में", live: true },
  { slug: "careers", titleEn: "Careers", titleHi: "करियर", live: false },
  { slug: "draft-x", titleEn: "", titleHi: "", live: false },
];
const services = [{ slug: "ac-repair", nameEn: "AC repair", nameHi: "AC रिपेयर" }];
const view = (key: MenuKey, over: Partial<AdminMenuView> = {}): AdminMenuView => ({ key, content: defaults[key], state: "default", updatedAt: null, ...over });
const menus = () => MENU_KEYS.map((k) => view(k, k === "footer_col_2" ? { state: "published", updatedAt: "2026-12-14T05:00:00.000Z" } : {}));

type Props = Parameters<typeof MenuManager>[0];
const renderManager = (over: Partial<Props> = {}) =>
  render(<MenuManager menus={menus()} defaults={defaults} pages={pages} services={services} canPublish t={t} te={en.errors} {...over} />);

const flush = () => act(async () => {});
const editor = () => screen.getByTestId("menu-editor");
const itemForm = () => screen.getByTestId("menu-item-form");
const pick = (name: string) => fireEvent.click(screen.getByRole("button", { name: new RegExp(`^${name}`) }));
const rows = () => within(editor()).getAllByTestId(/^menu-item-/).filter((r) => r.getAttribute("data-testid") !== "menu-item-form").map((r) => within(r).getByText(/./, { selector: "p.font-semibold" }).textContent);
const sentContent = (fn: { mock: { calls: unknown[][] } }) => (fn.mock.calls.at(-1)![0] as { content: MenuContent }).content;

beforeEach(() => vi.clearAllMocks());

describe("names and problems", () => {
  const items: MenuItem[] = [
    { id: "a", type: "page", target: "careers", labelEn: "", labelHi: "करियर", visible: true, newTab: false, badge: false, children: [{ id: "k", type: "url", target: "/x", labelEn: "", labelHi: "", visible: true, newTab: false, badge: false }] },
    { id: "s", type: "auto_services", target: "", labelEn: "", labelHi: "", visible: true, newTab: false, badge: false },
    { id: "c", type: "auto_cities", target: "", labelEn: "", labelHi: "", visible: true, newTab: false, badge: false },
    { id: "e", type: "page", target: "", labelEn: "", labelHi: "", visible: true, newTab: false, badge: false },
  ];

  it("an item's name: label, else what it links to", () => {
    expect(items.map((i) => itemName(i, t))).toEqual(["करियर", t.autoServices, t.autoCities, t.untitled]);
    expect(itemName(items[0]!.children![0]!, t)).toBe("/x");
  });

  it("problem codes in words", () => {
    expect(menuProblemLabel("titleEn", items, t)).toBe(`${t.titleLabel} · English`);
    expect(menuProblemLabel("titleHi", items, t)).toBe(`${t.titleLabel} · हिंदी`);
    expect(menuProblemLabel("a:page", items, t)).toBe(`करियर: ${t.problems.page}`);
    expect(menuProblemLabel("k:link", items, t)).toBe(`/x: ${t.problems.link}`);
    expect(menuProblemLabel("gone:labelEn", items, t)).toBe(t.problems.labelEn);
    expect(menuProblemLabel("a:other", items, t)).toBe("करियर: a:other");
    expect(menuProblemLabel("odd", items, t)).toBe("odd");
  });
});

describe("MenuManager", () => {
  it("lists the menus with their state and opens the header; footer menus have titles", () => {
    renderManager();
    const nav = within(screen.getByRole("navigation", { name: t.menusLabel }));
    expect(nav.getByRole("button", { name: /^Header/ })).toHaveAttribute("aria-pressed", "true");
    expect(nav.getByRole("button", { name: /^Footer column 2/ })).toHaveTextContent(t.states.published);
    expect(within(editor()).getByRole("heading", { level: 2 })).toHaveTextContent(t.names.header);
    expect(editor()).toHaveTextContent(t.hints.header);
    expect(within(editor()).queryByLabelText(`${t.titleLabel} · English`)).toBeNull();
    expect(rows()).toEqual(["Services", "How it works", "Become a partner"]);
    expect(editor()).toHaveTextContent(`${t.types.url}: /#services`);

    pick("Footer column 1");
    expect(within(editor()).getByLabelText(`${t.titleLabel} · English`)).toHaveValue("Services");
    expect(rows()).toEqual([t.autoServices]);
    expect(editor()).toHaveTextContent(t.types.auto_services);
    pick("Footer bottom");
    expect(editor()).toHaveTextContent(`${t.types.page}: /privacy`);
    // An empty menu says so.
    pick("Footer column 3");
    fireEvent.click(screen.getByRole("button", { name: `${t.delete}: ${t.autoCities}` }));
    expect(editor()).toHaveTextContent(t.empty);
  });

  it("adds a page with its title as labels, a service, an address; checks the address; the list fills up", () => {
    renderManager();
    pick("Footer column 2");
    fireEvent.click(screen.getByRole("button", { name: t.addItem }));
    expect(within(itemForm()).getByRole("heading")).toHaveTextContent(t.newItem);
    const types = within(itemForm()).getByLabelText(t.type);
    expect(within(types).getAllByRole("option").map((o) => o.textContent)).toEqual(Object.values(t.types));
    const page = within(itemForm()).getByLabelText(t.page);
    expect(within(page).getByRole("option", { name: `Careers · /careers ${t.notLive}` })).toBeInTheDocument();
    expect(within(page).getByRole("option", { name: `draft-x · /draft-x ${t.notLive}` })).toBeInTheDocument();
    // A page fills empty labels only; "no page" fills nothing.
    fireEvent.change(page, { target: { value: "about" } });
    expect(within(itemForm()).getByLabelText(`${t.label} · English`)).toHaveValue("About us");
    fireEvent.change(within(itemForm()).getByLabelText(`${t.label} · English`), { target: { value: "" } });
    fireEvent.change(within(itemForm()).getByLabelText(`${t.label} · हिंदी`), { target: { value: "" } });
    fireEvent.change(page, { target: { value: "" } });
    expect(within(itemForm()).getByLabelText(`${t.label} · English`)).toHaveValue("");
    fireEvent.change(page, { target: { value: "careers" } });
    expect(within(itemForm()).getByLabelText(`${t.label} · English`)).toHaveValue("Careers");
    expect(within(itemForm()).getByLabelText(`${t.label} · हिंदी`)).toHaveValue("करियर");
    fireEvent.click(within(itemForm()).getByLabelText(t.badge));
    fireEvent.click(within(itemForm()).getByLabelText(t.newTab));
    fireEvent.click(screen.getByRole("button", { name: t.doneItem }));
    expect(rows().at(-1)).toBe("Careers");
    expect(editor()).toHaveTextContent(`${t.types.page}: /careers ${t.notLive}`);
    expect(editor()).toHaveTextContent(t.badgeChip);
    expect(editor()).toHaveTextContent(t.newTabChip);
    expect(screen.getByRole("button", { name: /^Footer column 2/ })).toHaveTextContent(t.unsaved);

    // A service: labels from its name; a label already typed stays.
    fireEvent.click(screen.getByRole("button", { name: t.addItem }));
    fireEvent.change(within(itemForm()).getByLabelText(t.type), { target: { value: "service" } });
    fireEvent.change(within(itemForm()).getByLabelText(`${t.label} · English`), { target: { value: "Cooling" } });
    fireEvent.change(within(itemForm()).getByLabelText(t.service), { target: { value: "ac-repair" } });
    expect(within(itemForm()).getByLabelText(`${t.label} · English`)).toHaveValue("Cooling");
    expect(within(itemForm()).getByLabelText(`${t.label} · हिंदी`)).toHaveValue("AC रिपेयर");
    fireEvent.change(within(itemForm()).getByLabelText(t.service), { target: { value: "" } });
    fireEvent.change(within(itemForm()).getByLabelText(t.service), { target: { value: "ac-repair" } });
    fireEvent.click(screen.getByRole("button", { name: t.doneItem }));
    expect(editor()).toHaveTextContent(`${t.types.service}: /services/ac-repair`);

    // An address: a bad one can't be added.
    fireEvent.click(screen.getByRole("button", { name: t.addItem }));
    fireEvent.change(within(itemForm()).getByLabelText(t.type), { target: { value: "url" } });
    const link = within(itemForm()).getByLabelText(t.link);
    expect(screen.getByText(t.linkHint)).toBeInTheDocument();
    fireEvent.change(link, { target: { value: "//evil.example" } });
    expect(link).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByText(t.linkInvalid)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: t.doneItem })).toBeDisabled();
    fireEvent.change(link, { target: { value: "https://example.org/jobs" } });
    fireEvent.change(within(itemForm()).getByLabelText(`${t.label} · English`), { target: { value: "Jobs" } });
    fireEvent.click(within(itemForm()).getByLabelText(t.visible));
    fireEvent.click(screen.getByRole("button", { name: t.doneItem }));
    expect(editor()).toHaveTextContent(t.hiddenChip);
    expect(rows()).toHaveLength(8);

    // Auto items: labels aren't asked for and are cleared.
    fireEvent.click(screen.getByRole("button", { name: t.addItem }));
    fireEvent.change(within(itemForm()).getByLabelText(t.type), { target: { value: "auto_cities" } });
    expect(itemForm()).toHaveTextContent(t.autoCitiesHint);
    fireEvent.change(within(itemForm()).getByLabelText(t.type), { target: { value: "auto_services" } });
    expect(itemForm()).toHaveTextContent(t.autoServicesHint);
    expect(within(itemForm()).queryByLabelText(`${t.label} · English`)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: t.doneItem }));
    expect(rows().at(-1)).toBe(t.autoServices);

    // Up to 12.
    for (let i = 0; i < 3; i++) {
      fireEvent.click(screen.getByRole("button", { name: t.addItem }));
      fireEvent.click(screen.getByRole("button", { name: t.doneItem }));
    }
    expect(rows()).toHaveLength(12);
    expect(screen.getByRole("button", { name: t.addItem })).toBeDisabled();
  });

  it("the header: no auto types; items move under another and back, edited in place; sub-items reorder and delete", () => {
    renderManager();
    fireEvent.click(screen.getByRole("button", { name: `${t.edit}: Become a partner` }));
    expect(within(itemForm()).getByRole("heading")).toHaveTextContent(t.editItem);
    expect(within(within(itemForm()).getByLabelText(t.type)).queryByRole("option", { name: t.types.auto_services })).toBeNull();
    const under = within(itemForm()).getByLabelText(t.under);
    expect(within(under).getAllByRole("option").map((o) => o.textContent)).toEqual([t.topLevel, "Services", "How it works"]);
    fireEvent.change(under, { target: { value: "header-1" } });
    fireEvent.click(screen.getByRole("button", { name: t.doneItem }));
    const sub = screen.getByRole("list", { name: `${t.subItemsOf} Services` });
    expect(within(sub).getByText("Become a partner")).toBeInTheDocument();
    expect(rows()).toEqual(["Services", "Become a partner", "How it works"]);

    // A parent can't go under another; its own form offers only the top level.
    fireEvent.click(screen.getByRole("button", { name: `${t.edit}: Services` }));
    expect(within(within(itemForm()).getByLabelText(t.under)).getAllByRole("option")).toHaveLength(1);
    fireEvent.change(within(itemForm()).getByLabelText(`${t.label} · English`), { target: { value: "Our services" } });
    fireEvent.click(screen.getByRole("button", { name: t.doneItem }));
    expect(rows()).toEqual(["Our services", "Become a partner", "How it works"]);

    // A second sub-item, then edit one in place, reorder, move one back up, delete one.
    fireEvent.click(screen.getByRole("button", { name: `${t.edit}: How it works` }));
    fireEvent.change(within(itemForm()).getByLabelText(t.under), { target: { value: "header-1" } });
    fireEvent.click(screen.getByRole("button", { name: t.doneItem }));
    fireEvent.click(screen.getByRole("button", { name: `${t.edit}: How it works` }));
    fireEvent.change(within(itemForm()).getByLabelText(`${t.label} · English`), { target: { value: "Steps" } });
    fireEvent.click(screen.getByRole("button", { name: t.doneItem }));
    expect(rows()).toEqual(["Our services", "Become a partner", "Steps"]);
    fireEvent.click(screen.getByRole("button", { name: `${t.moveUp}: Steps` }));
    expect(rows()).toEqual(["Our services", "Steps", "Become a partner"]);
    fireEvent.click(screen.getByRole("button", { name: `${t.edit}: Steps` }));
    fireEvent.change(within(itemForm()).getByLabelText(t.under), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: t.doneItem }));
    expect(rows()).toEqual(["Our services", "Become a partner", "Steps"]);
    fireEvent.click(screen.getByRole("button", { name: `${t.delete}: Become a partner` }));
    expect(rows()).toEqual(["Our services", "Steps"]);
    expect(screen.queryByRole("list", { name: `${t.subItemsOf} Our services` })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: `${t.moveDown}: Our services` }));
    expect(rows()).toEqual(["Steps", "Our services"]);
    // A top-level item edited in place keeps its place.
    fireEvent.click(screen.getByRole("button", { name: `${t.edit}: Steps` }));
    fireEvent.change(within(itemForm()).getByLabelText(`${t.label} · English`), { target: { value: "How we work" } });
    fireEvent.click(screen.getByRole("button", { name: t.doneItem }));
    expect(rows()).toEqual(["How we work", "Our services"]);
  });

  it("a full sub-item list: the form says so", () => {
    const kids = Array.from({ length: 8 }, (_, i): MenuItem => ({ id: `k${i}`, type: "url", target: "/track", labelEn: `Kid ${i}`, labelHi: "", visible: true, newTab: false, badge: false }));
    const header: MenuContent = { titleEn: "", titleHi: "", items: [{ ...defaults.header.items[0]!, children: kids }, defaults.header.items[1]!] };
    renderManager({ menus: MENU_KEYS.map((k) => (k === "header" ? view(k, { content: header }) : view(k))) });
    fireEvent.click(screen.getByRole("button", { name: t.addItem }));
    fireEvent.change(within(itemForm()).getByLabelText(t.under), { target: { value: "header-1" } });
    expect(itemForm()).toHaveTextContent(t.full);
    expect(screen.getByRole("button", { name: t.doneItem })).toBeDisabled();
    // Under an item with no sub-items yet: room.
    fireEvent.change(within(itemForm()).getByLabelText(t.under), { target: { value: "header-2" } });
    expect(itemForm()).not.toHaveTextContent(t.full);
    fireEvent.click(screen.getByRole("button", { name: t.cancel }));
    expect(screen.queryByTestId("menu-item-form")).toBeNull();
    // Sub-items reorder within their list; the other items stay.
    fireEvent.click(screen.getByRole("button", { name: `${t.moveDown}: Kid 0` }));
    expect(rows().slice(0, 3)).toEqual(["Services", "Kid 1", "Kid 0"]);
    expect(rows().at(-1)).toBe("How it works");
  });

  it("saves the draft, publishes, lists the problems by item, discards, starts from the default", async () => {
    renderManager();
    pick("Footer column 2");
    fireEvent.change(within(editor()).getByLabelText(`${t.titleLabel} · हिंदी`), { target: { value: "" } });
    // While an item is open, the menu can't be saved.
    fireEvent.click(screen.getByRole("button", { name: t.addItem }));
    expect(screen.getByRole("button", { name: t.saveDraft })).toBeDisabled();
    expect(editor()).toHaveTextContent(t.finishItem);
    fireEvent.change(within(itemForm()).getByLabelText(t.page), { target: { value: "careers" } });
    fireEvent.click(screen.getByRole("button", { name: t.doneItem }));

    fireEvent.click(screen.getByRole("button", { name: t.saveDraft }));
    expect(screen.getByRole("button", { name: t.saving })).toBeDisabled();
    await flush();
    expect(actions.saveMenuDraftAction).toHaveBeenCalledWith(expect.objectContaining({ key: "footer_col_2", loaded: "2026-12-14T05:00:00.000Z" }));
    expect(sentContent(actions.saveMenuDraftAction).titleHi).toBe("");
    expect(screen.getByRole("status")).toHaveTextContent(t.saved);
    expect(screen.getByRole("button", { name: /^Footer column 2/ })).not.toHaveTextContent(t.unsaved);

    const careers = sentContent(actions.saveMenuDraftAction).items.at(-1)!.id;
    actions.publishMenuAction.mockResolvedValueOnce({ ok: false, code: "CONTENT_INCOMPLETE", detail: `titleHi,${careers}:page` });
    fireEvent.click(screen.getByRole("button", { name: t.publish }));
    await flush();
    expect(actions.publishMenuAction).toHaveBeenCalledWith(expect.objectContaining({ loaded: "2026-12-14T06:00:00.000Z" }));
    const problems = within(screen.getByTestId("menu-problems"));
    expect(problems.getByText(`${t.titleLabel} · हिंदी`)).toBeInTheDocument();
    expect(problems.getByText(`Careers: ${t.problems.page}`)).toBeInTheDocument();

    actions.publishMenuAction.mockResolvedValueOnce({ ok: false, code: "CONTENT_INCOMPLETE" });
    fireEvent.click(screen.getByRole("button", { name: t.publish }));
    await flush();
    expect(screen.getByRole("alert")).toHaveTextContent(en.errors.CONTENT_INCOMPLETE);

    actions.publishMenuAction.mockResolvedValueOnce({ ok: false, code: "CONTENT_CHANGED" });
    fireEvent.click(screen.getByRole("button", { name: t.publish }));
    await flush();
    expect(screen.getByRole("alert")).toHaveTextContent(en.errors.CONTENT_CHANGED);

    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    actions.publishMenuAction.mockRejectedValueOnce(new Error("offline"));
    fireEvent.click(screen.getByRole("button", { name: t.publish }));
    await flush();
    expect(screen.getByRole("alert")).toHaveTextContent(en.errors.network);
    online.mockRestore();
    actions.publishMenuAction.mockRejectedValueOnce(new Error("boom"));
    fireEvent.click(screen.getByRole("button", { name: t.publish }));
    await flush();
    expect(screen.getByRole("alert")).toHaveTextContent(en.errors.generic);

    fireEvent.click(screen.getByRole("button", { name: t.publish }));
    await flush();
    expect(screen.getByRole("status")).toHaveTextContent(t.published);

    // Start from the default: the list goes back to the code default (unsaved).
    fireEvent.click(screen.getByRole("button", { name: t.useDefault }));
    expect(rows()).toEqual(["Track booking", "FAQ", "About us", "Contact us", "Become a partner"]);
    expect(screen.getByRole("button", { name: /^Footer column 2/ })).toHaveTextContent(t.unsaved);
  });

  it("discard needs unpublished changes; it sends the loaded time", async () => {
    const changed = MENU_KEYS.map((k) => view(k, k === "header" ? { state: "changed", updatedAt: "2026-12-14T05:30:00.000Z" } : {}));
    renderManager({ menus: changed });
    fireEvent.click(screen.getByRole("button", { name: t.discard }));
    await flush();
    expect(actions.discardMenuDraftAction).toHaveBeenCalledWith({ key: "header", loaded: "2026-12-14T05:30:00.000Z" });
    expect(screen.getByRole("status")).toHaveTextContent(t.discarded);
    pick("Footer column 1");
    expect(screen.getByRole("button", { name: t.discard })).toBeDisabled();
  });

  it("without publish rights Publish is off; new props replace menus without unsaved edits only", () => {
    const { rerender } = renderManager({ canPublish: false });
    expect(screen.getByRole("button", { name: t.publish })).toBeDisabled();
    expect(editor()).toHaveTextContent(t.noPublish);
    // Unsaved edit on the header; footer column 1 untouched.
    fireEvent.click(screen.getByRole("button", { name: `${t.delete}: Services` }));
    const next = MENU_KEYS.map((k) =>
      view(k, { content: { ...defaults[k], items: defaults[k].items.slice(0, 1) }, state: "changed", updatedAt: "2026-12-14T07:00:00.000Z" }),
    );
    rerender(<MenuManager menus={next} defaults={defaults} pages={pages} services={services} canPublish={false} t={t} te={en.errors} />);
    expect(rows()).toEqual(["How it works", "Become a partner"]);
    pick("Footer column 2");
    expect(rows()).toEqual(["Track booking"]);
  });
});

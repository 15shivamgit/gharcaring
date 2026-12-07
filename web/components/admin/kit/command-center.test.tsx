import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import en from "@/messages/en.json";
import type { AdminSearchResult } from "@/lib/data/admin-search";

// AC-T02 (09 §5): Ctrl/⌘+K palette (pages, bookings, customers, partners) and the shortcuts.

const nav = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => nav }));
const { CommandCenter } = await import("./command-center");

beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.removeAttribute("open");
    this.dispatchEvent(new Event("close"));
  };
});

const k = en.admin.kit;
const pages = [
  { label: "Dashboard", href: "/en/admin" },
  { label: "Bookings", href: "/en/admin/bookings" },
];
const found: AdminSearchResult = {
  bookings: [{ id: "b1", code: "GC2612-00042", status: "pending", city: "Begusarai", nameEn: "AC repair", nameHi: "एसी रिपेयर" }],
  customers: [
    { id: "c1", name: "Sunita Devi", phone: "98•••••210" },
    { id: "c2", name: null, phone: "+919800000210" },
  ],
  partners: [
    { id: "p1", name: "Raju", phone: "97•••••210", city: null, status: "approved" },
    { id: "p2", name: null, phone: "96•••••210", city: "Patna", status: "draft" },
  ],
};

type Search = (q: string) => Promise<AdminSearchResult | { ok: false; code: "FORBIDDEN" }>;
const ALL_LINKS = { bookings: "/en/admin/bookings", newBooking: "/en/admin/bookings/new" };
function setup({ search = vi.fn<Search>(async () => found), locale = "en", links = ALL_LINKS as { bookings?: string; newBooking?: string } } = {}) {
  render(
    <>
      <input aria-label="Other field" />
      <CommandCenter locale={locale} pages={pages} links={{ dashboard: "/en/admin", ...links }} search={search} labels={k} statusLabels={en.status} />
    </>,
  );
  return { search };
}
const key = (k: string, init: KeyboardEventInit = {}) => act(() => void fireEvent.keyDown(document.body, { key: k, ...init }));
const palette = () => screen.getByRole("dialog", { name: k.searchTitle });
const input = () => screen.getByRole("combobox", { name: k.searchLabel });
const type = (text: string) => act(() => void fireEvent.change(input(), { target: { value: text } }));
const options = () => screen.queryAllByRole("option").map((o) => o.textContent);

beforeEach(() => nav.push.mockReset());

describe("the palette", () => {
  it("says when it is ready: not in the server HTML, yes once running", () => {
    const html = renderToString(<CommandCenter locale="en" pages={pages} links={{ dashboard: "/en/admin" }} search={vi.fn()} labels={k} statusLabels={en.status} />);
    expect(html).toContain('data-testid="palette-open"');
    expect(html).not.toContain("data-ready");
    setup();
    expect(screen.getByTestId("palette-open")).toHaveAttribute("data-ready", "true");
  });

  it("Ctrl+K opens it focused, with this role's pages; Ctrl+K again closes it", () => {
    setup();
    key("k", { ctrlKey: true });
    expect(palette()).toBeInTheDocument();
    expect(input()).toHaveFocus();
    expect(options()).toEqual(["Dashboard", "Bookings"]);
    expect(screen.getByRole("status")).toHaveTextContent(k.typeMore);
    key("K", { metaKey: true });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("finds a booking by code and a customer by phone digits; Enter opens the active one", async () => {
    const { search } = setup();
    fireEvent.click(screen.getByTestId("palette-open"));
    await type("0210");
    expect(screen.getByRole("status")).toHaveTextContent(k.searching);
    await waitFor(() => expect(options()).toHaveLength(5));
    expect(search).toHaveBeenCalledWith("0210");
    expect(options()).toEqual([
      "GC2612-00042AC repair · Begusarai · Pending",
      `Sunita Devi98•••••210 · ${k.customerBookings}`,
      `+919800000210+919800000210 · ${k.customerBookings}`,
      "Raju97•••••210",
      "96•••••21096•••••210 · Patna",
    ]);
    expect(within(palette()).getByRole("group", { name: k.customers })).toBeInTheDocument();
    expect(screen.queryByRole("status")).toBeNull();

    fireEvent.keyDown(input(), { key: "ArrowDown" });
    expect(screen.getAllByRole("option")[1]).toHaveAttribute("aria-selected", "true");
    expect(input()).toHaveAttribute("aria-activedescendant", screen.getAllByRole("option")[1]!.id);
    fireEvent.keyDown(input(), { key: "ArrowUp" });
    fireEvent.keyDown(input(), { key: "ArrowUp" });
    expect(screen.getAllByRole("option")[4]).toHaveAttribute("aria-selected", "true");
    fireEvent.keyDown(input(), { key: "Tab" });
    fireEvent.keyDown(input(), { key: "Enter" });
    expect(nav.push).toHaveBeenCalledWith("/en/admin/partners/p2");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("clicking a result opens it: a customer opens their bookings; mouse moves the highlight", async () => {
    setup();
    key("k", { ctrlKey: true });
    await type("sunita");
    const sunita = await screen.findByRole("option", { name: /Sunita Devi/ });
    fireEvent.mouseMove(sunita);
    expect(sunita).toHaveAttribute("aria-selected", "true");
    fireEvent.click(sunita);
    expect(nav.push).toHaveBeenCalledWith("/en/admin/bookings?customer=c1");
  });

  it("pages filter by name; nothing found; Enter with nothing does nothing", async () => {
    setup({ search: vi.fn<Search>(async () => ({ bookings: [], customers: [], partners: [] })) });
    key("k", { ctrlKey: true });
    await type("boo");
    await waitFor(() => expect(screen.queryByText(k.searching)).toBeNull());
    expect(options()).toEqual(["Bookings"]);
    await type("zzz");
    await screen.findByText(k.noResults);
    fireEvent.keyDown(input(), { key: "ArrowDown" });
    fireEvent.keyDown(input(), { key: "Enter" });
    expect(nav.push).not.toHaveBeenCalled();
  });

  it("a refused or failed search says so", async () => {
    let fail = false;
    setup({
      search: vi.fn<Search>(async () => {
        if (fail) throw new Error("offline");
        return { ok: false, code: "FORBIDDEN" };
      }),
    });
    key("k", { ctrlKey: true });
    await type("GC26");
    await screen.findByText(k.searchFailed);
    fail = true;
    await type("GC261");
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent(k.searchFailed));
  });

  it("an older answer never replaces a newer one; Hindi shows Hindi service names", async () => {
    const answers: ((r: AdminSearchResult) => void)[] = [];
    setup({ locale: "hi", search: vi.fn<Search>(() => new Promise((resolve) => answers.push(resolve))) });
    key("k", { ctrlKey: true });
    await type("GC1");
    await waitFor(() => expect(answers).toHaveLength(1));
    await type("GC2");
    await waitFor(() => expect(answers).toHaveLength(2));
    await act(async () => answers[1]!(found));
    await act(async () => answers[0]!({ bookings: [], customers: [], partners: [] }));
    expect(screen.getByRole("option", { name: /GC2612-00042/ })).toHaveTextContent("एसी रिपेयर");
  });

  it("a failure for an older query is ignored too", async () => {
    const calls: { reject: (e: Error) => void; resolve: (r: AdminSearchResult) => void }[] = [];
    setup({ search: vi.fn<Search>(() => new Promise((resolve, reject) => calls.push({ resolve, reject }))) });
    key("k", { ctrlKey: true });
    await type("GC1");
    await waitFor(() => expect(calls).toHaveLength(1));
    await type("GC2");
    await waitFor(() => expect(calls).toHaveLength(2));
    await act(async () => calls[1]!.resolve(found));
    await act(async () => calls[0]!.reject(new Error("late")));
    expect(screen.queryByText(k.searchFailed)).toBeNull();
  });
});

describe("shortcuts", () => {
  it("g d, g b and n go to their pages; a slow g doesn't count", () => {
    setup();
    key("g");
    key("d");
    expect(nav.push).toHaveBeenLastCalledWith("/en/admin");
    key("g");
    key("b");
    expect(nav.push).toHaveBeenLastCalledWith("/en/admin/bookings");
    key("n");
    expect(nav.push).toHaveBeenLastCalledWith("/en/admin/bookings/new");
    nav.push.mockReset();
    const now = vi.spyOn(Date, "now");
    now.mockReturnValue(1_000);
    key("g");
    now.mockReturnValue(5_000);
    key("d");
    now.mockRestore();
    key("x");
    key("d");
    expect(nav.push).not.toHaveBeenCalled();
  });

  it("without bookings or new-booking rights, g b and n do nothing and aren't listed", () => {
    setup({ links: {} });
    key("g");
    key("b");
    key("n");
    expect(nav.push).not.toHaveBeenCalled();
    key("?");
    expect(within(screen.getByTestId("shortcut-list")).queryByText(k.shortcuts.bookings)).toBeNull();
    expect(within(screen.getByTestId("shortcut-list")).queryByText(k.shortcuts.newBooking)).toBeNull();
  });

  it("? lists the shortcuts; while a dialog is open single keys are ignored", () => {
    setup();
    key("?");
    const list = screen.getByTestId("shortcut-list");
    expect(within(list).getByText(k.shortcuts.palette)).toBeInTheDocument();
    expect(within(list).getAllByText(k.then)).toHaveLength(2);
    key("n");
    expect(nav.push).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: k.close }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("/ focuses the page's search box, or opens the palette when there is none", () => {
    setup();
    key("/");
    expect(palette()).toBeInTheDocument();
    fireEvent.click(within(palette()).getByRole("button", { name: k.close }));
    const box = document.createElement("input");
    box.setAttribute("data-admin-search", "");
    document.body.append(box);
    key("/");
    expect(box).toHaveFocus();
    box.remove();
  });

  it("ignored while typing in a field or with Ctrl/Alt held", () => {
    setup();
    const other = screen.getByRole("textbox", { name: "Other field" });
    act(() => void fireEvent.keyDown(other, { key: "n" }));
    key("n", { altKey: true });
    key("n", { ctrlKey: true });
    expect(nav.push).not.toHaveBeenCalled();
  });
});

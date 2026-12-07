import { afterEach, describe, expect, it } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import en from "@/messages/en.json";
import { MAX_VIEWS, SavedViews } from "./saved-views";

// AC-T02 (09 §5): the current filters saved under a name, per table, on this device.

const k = en.admin.kit;
const KEY = "gc-admin-views:bookings";
const stored = () => JSON.parse(localStorage.getItem(KEY) ?? "[]");
const name = () => screen.getByLabelText(k.viewName);
const save = () => fireEvent.click(screen.getByRole("button", { name: k.saveView }));

afterEach(() => localStorage.clear());

describe("SavedViews", () => {
  it("empty at first; saving needs a name; a saved view is a link to the list with its query", () => {
    render(<SavedViews tableId="bookings" base="/en/admin/bookings" query="status=pending&city=Patna" labels={k} />);
    expect(screen.getByText(k.noViews)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: k.saveView })).toBeDisabled();

    fireEvent.change(name(), { target: { value: "  Patna · Pending  " } });
    save();
    expect(stored()).toEqual([{ name: "Patna · Pending", query: "status=pending&city=Patna" }]);
    expect(screen.getByRole("link", { name: "Patna · Pending" })).toHaveAttribute("href", "/en/admin/bookings?status=pending&city=Patna");
    expect(name()).toHaveValue("");
  });

  it("the same name replaces the view; delete removes it; no query links to the plain list", () => {
    localStorage.setItem(KEY, JSON.stringify([{ name: "All", query: "status=pending" }, { bad: true }, "x"]));
    render(<SavedViews tableId="bookings" base="/en/admin/bookings" query="" labels={k} />);
    expect(within(screen.getByTestId("saved-views")).getAllByRole("link")).toHaveLength(1);

    fireEvent.change(name(), { target: { value: "All" } });
    save();
    expect(stored()).toEqual([{ name: "All", query: "" }]);
    expect(screen.getByRole("link", { name: "All" })).toHaveAttribute("href", "/en/admin/bookings");

    fireEvent.click(screen.getByRole("button", { name: "Delete view: All" }));
    expect(stored()).toEqual([]);
    expect(screen.getByText(k.noViews)).toBeInTheDocument();
  });

  it(`at ${MAX_VIEWS} views a new name is refused (replacing one still works)`, () => {
    localStorage.setItem(KEY, JSON.stringify(Array.from({ length: MAX_VIEWS }, (_, i) => ({ name: `V${i}`, query: "" }))));
    render(<SavedViews tableId="bookings" base="/b" query="q=1" labels={k} />);
    fireEvent.change(name(), { target: { value: "New" } });
    expect(screen.getByText(`You can keep up to ${MAX_VIEWS} views. Delete one first.`)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: k.saveView })).toBeDisabled();
    // Enter in the box doesn't save either.
    fireEvent.submit(name().closest("form")!);
    expect(stored()).toHaveLength(MAX_VIEWS);

    fireEvent.change(name(), { target: { value: "V3" } });
    save();
    expect(stored().find((v: { name: string }) => v.name === "V3").query).toBe("q=1");
  });
});

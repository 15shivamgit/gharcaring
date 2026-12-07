import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import en from "@/messages/en.json";
import { ColumnChooser } from "./column-chooser";

// AC-T02 (09 §5): show / hide columns, kept per table on this device.

const columns = [
  { key: "customer", label: "Customer" },
  { key: "amount", label: "Amount" },
];
const style = (container: HTMLElement) => container.querySelector("style")?.textContent ?? "";

afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

describe("ColumnChooser", () => {
  it("unchecking hides the column with a style rule and remembers it; checking shows it again", () => {
    const { container } = render(<ColumnChooser tableId="bookings" columns={columns} labels={en.admin.kit} />);
    const amount = screen.getByRole("checkbox", { name: "Amount" });
    expect(amount).toBeChecked();
    expect(container.querySelector("style")).toBeNull();

    fireEvent.click(amount);
    expect(amount).not.toBeChecked();
    expect(style(container)).toBe('[data-table="bookings"] [data-col="amount"]{display:none}');
    expect(JSON.parse(localStorage.getItem("gc-admin-cols:bookings")!)).toEqual(["amount"]);
    expect(screen.getByText("−1")).toBeInTheDocument();

    fireEvent.click(amount);
    expect(amount).toBeChecked();
    expect(container.querySelector("style")).toBeNull();
    expect(screen.getByRole("group", { name: en.admin.kit.columnsLabel })).toBeInTheDocument();
  });

  it("reads the saved choice; ignores unknown or unsafe keys; follows another tab", () => {
    localStorage.setItem("gc-admin-cols:bookings", JSON.stringify(["customer", "gone", 'x"]{}', 7]));
    const { container } = render(<ColumnChooser tableId="bookings" columns={columns} labels={en.admin.kit} />);
    expect(screen.getByRole("checkbox", { name: "Customer" })).not.toBeChecked();
    expect(style(container)).toBe('[data-table="bookings"] [data-col="customer"]{display:none}');

    localStorage.setItem("gc-admin-cols:bookings", "[]");
    act(() => void window.dispatchEvent(new StorageEvent("storage", { key: "gc-admin-cols:bookings" })));
    expect(screen.getByRole("checkbox", { name: "Customer" })).toBeChecked();
  });

  it("an unsafe table id never goes into the style rule", () => {
    localStorage.setItem('gc-admin-cols:a"]', JSON.stringify(["amount"]));
    const { container } = render(<ColumnChooser tableId={'a"]'} columns={columns} labels={en.admin.kit} />);
    expect(screen.getByRole("checkbox", { name: "Amount" })).not.toBeChecked();
    expect(container.querySelector("style")).toBeNull();
  });

  it("storage that fails or holds junk leaves every column showing", () => {
    localStorage.setItem("gc-admin-cols:bookings", "{not json");
    const { unmount } = render(<ColumnChooser tableId="bookings" columns={columns} labels={en.admin.kit} />);
    expect(screen.getByRole("checkbox", { name: "Amount" })).toBeChecked();
    unmount();

    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("denied");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("full");
    });
    render(<ColumnChooser tableId="bookings" columns={columns} labels={en.admin.kit} />);
    const amount = screen.getByRole("checkbox", { name: "Amount" });
    fireEvent.click(amount);
    expect(amount).toBeChecked();
  });
});

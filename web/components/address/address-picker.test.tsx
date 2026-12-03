import { beforeAll, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import en from "@/messages/en.json";
import { AddressPicker, type PickerAddress } from "./address-picker";

// jsdom has no modal dialogs; the browser behaviour itself is covered by Playwright.
beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.removeAttribute("open");
    this.dispatchEvent(new Event("close"));
  };
});

const base = { area: "Vishnupur", city: "Begusarai", pincode: "851101" };
const list: PickerAddress[] = [
  { ...base, id: "a1", label: "Office", line1: "Shop 3", isDefault: false },
  { ...base, id: "a2", label: "Home", line1: "House 12", isDefault: true },
];

function hiddenValue(container: HTMLElement) {
  return (container.querySelector('input[type="hidden"][name="addressId"]') as HTMLInputElement).value;
}

describe("AddressPicker", () => {
  it("starts on the default address and submits its id", () => {
    const { container } = render(<AddressPicker addresses={list} addNewHref="/en/app/addresses/new" locale="en" t={en.addresses} />);
    expect(screen.getByTestId("picker-selected")).toHaveTextContent("House 12, Vishnupur, Begusarai 851101");
    expect(hiddenValue(container)).toBe("a2");
  });

  it("choosing another address in the sheet updates the hidden input and closes the sheet", () => {
    const onChange = vi.fn();
    const { container } = render(
      <AddressPicker addresses={list} addNewHref="/x" locale="hi" t={en.addresses} onChange={onChange} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Change" }));
    expect(container.querySelector("dialog")).toHaveAttribute("open");

    fireEvent.click(screen.getByRole("radio", { name: /Shop 3/ }));
    expect(hiddenValue(container)).toBe("a1");
    expect(onChange).toHaveBeenCalledWith("a1");
    expect(container.querySelector("dialog")).not.toHaveAttribute("open");
    // City shown in the page language.
    expect(screen.getByTestId("picker-selected")).toHaveTextContent("Shop 3, Vishnupur, बेगूसराय 851101");
  });

  it("with no saved addresses shows only 'Add new address'", () => {
    render(<AddressPicker addresses={[]} addNewHref="/en/app/addresses/new?next=%2Fen%2Fapp" locale="en" t={en.addresses} />);
    expect(screen.getByRole("link", { name: "Add new address" })).toHaveAttribute(
      "href",
      "/en/app/addresses/new?next=%2Fen%2Fapp",
    );
  });
});

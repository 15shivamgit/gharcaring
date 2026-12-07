import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import en from "@/messages/en.json";
import { EnHiFields } from "./en-hi-fields";

// AC-T02 (09 §5 Forms): one field, "English" · "हिंदी" tabs, a missing-language warning.

const k = en.admin.kit;
const tab = (name: string) => screen.getByRole("tab", { name: new RegExp(name) });

describe("EnHiFields", () => {
  it("both inputs are in the form; tabs switch the visible one (click and arrow keys)", () => {
    render(
      <form data-testid="form">
        <EnHiFields label="Title" en={{ name: "titleEn", defaultValue: "AC repair" }} hi={{ name: "titleHi", defaultValue: "एसी रिपेयर" }} labels={k} />
      </form>,
    );
    const data = new FormData(screen.getByTestId("form") as HTMLFormElement);
    expect([data.get("titleEn"), data.get("titleHi")]).toEqual(["AC repair", "एसी रिपेयर"]);
    expect(tab("English")).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("textbox", { name: "Title (English)" })).toBeVisible();
    expect(screen.queryByRole("textbox", { name: "Title (हिंदी)" })).toBeNull();

    fireEvent.click(tab("हिंदी"));
    expect(screen.getByRole("textbox", { name: "Title (हिंदी)" })).toHaveAttribute("lang", "hi");
    fireEvent.keyDown(tab("हिंदी"), { key: "ArrowLeft" });
    expect(tab("English")).toHaveAttribute("aria-selected", "true");
    expect(tab("English")).toHaveFocus();
    fireEvent.keyDown(tab("English"), { key: "ArrowRight" });
    expect(tab("हिंदी")).toHaveAttribute("aria-selected", "true");
    fireEvent.keyDown(tab("हिंदी"), { key: "Enter" });
    expect(tab("हिंदी")).toHaveAttribute("aria-selected", "true");
  });

  it("warns when one language is filled and the other isn't; counts characters", () => {
    render(<EnHiFields label="Body" multiline rows={4} maxLength={50} en={{ name: "bodyEn" }} hi={{ name: "bodyHi" }} labels={k} />);
    const english = screen.getByRole("textbox", { name: "Body (English)" });
    expect(english.tagName).toBe("TEXTAREA");
    expect(screen.queryByText("हिंदी text is missing.")).toBeNull();
    fireEvent.change(english, { target: { value: "Hello" } });
    expect(screen.getByText("0/50", { exact: true })).not.toBeVisible();
    expect(screen.getByText("5/50")).toBeVisible();
    fireEvent.click(tab("हिंदी"));
    expect(screen.getByText("हिंदी text is missing.")).toBeVisible();
    fireEvent.change(screen.getByRole("textbox", { name: "Body (हिंदी)" }), { target: { value: "नमस्ते" } });
    expect(screen.queryByText("हिंदी text is missing.")).toBeNull();
  });
});

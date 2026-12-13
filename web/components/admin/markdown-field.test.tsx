import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import en from "@/messages/en.json";
import type { TokenValues } from "@/lib/cms/tokens";
import { applyTool, insertToken, MarkdownField, type InsertItem } from "./markdown-field";

// AC-T11 (09 §7.3): the page body field — toolbar, Write · Preview.

const t = en.admin.pageEditor.markdown;

describe("applyTool", () => {
  it("wraps the selection, or a placeholder, and selects the text inside", () => {
    expect(applyTool("make this bold", 10, 14, "bold")).toEqual({ text: "make this **bold**", start: 12, end: 16 });
    expect(applyTool("ab", 1, 1, "italic")).toEqual({ text: "a*italic*b", start: 2, end: 8 });
    expect(applyTool("see", 0, 3, "link")).toEqual({ text: "[see](https://)", start: 1, end: 4 });
  });

  it("prefixes every line the selection touches", () => {
    expect(applyTool("one\ntwo\nthree", 1, 6, "list")).toEqual({ text: "- one\n- two\nthree", start: 0, end: 11 });
    expect(applyTool("one\ntwo", 0, 7, "numbered").text).toBe("1. one\n2. two");
    expect(applyTool("intro\nTitle", 8, 8, "heading").text).toBe("intro\n## Title");
    expect(applyTool("said", 0, 0, "quote").text).toBe("> said");
    // A selection ending right after a line break leaves the next line alone.
    expect(applyTool("one\ntwo", 0, 4, "list").text).toBe("- one\ntwo");
  });
});

const values: TokenValues = {
  tokens: { warranty_days: "30", support_phone: null },
  conditions: { "payment.online_enabled": true },
  labels: { warranty_days: "Warranty (days)", support_phone: "Support phone" },
};
const insert: InsertItem[] = [
  { name: "warranty_days", label: "Warranty (days)", kind: "token" },
  { name: "payment.online_enabled", label: "Online payment is on", kind: "condition" },
];

function Field({ initial = "", tokens = false }: { initial?: string; tokens?: boolean }) {
  const [value, setValue] = useState(initial);
  return <MarkdownField label="Text" lang="hi" value={value} onChange={setValue} invalid={initial === "bad"} {...(tokens ? { insert, values } : {})} t={t} />;
}

describe("insertToken (AC-T24)", () => {
  it("a token at the caret; a condition around the selection", () => {
    expect(insertToken("ab", 1, 1, { name: "warranty_days", kind: "token" })).toEqual({ text: "a{{warranty_days}}b", start: 18, end: 18 });
    expect(insertToken("pay now", 4, 7, { name: "payment.online_enabled", kind: "condition" })).toEqual({
      text: "pay {{#if payment.online_enabled}}now{{/if}}",
      start: 34,
      end: 37,
    });
  });
});

describe("MarkdownField", () => {
  it("toolbar buttons change the text and put the selection back", async () => {
    const frames: FrameRequestCallback[] = [];
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => (frames.push(cb), 1));
    render(<Field initial="hello" />);
    const area = screen.getByLabelText("Text") as HTMLTextAreaElement;
    expect(area).toHaveAttribute("lang", "hi");
    area.setSelectionRange(0, 5);
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: t.tools.bold })));
    expect(area.value).toBe("**hello**");
    frames.forEach((cb) => cb(0));
    expect([area.selectionStart, area.selectionEnd]).toEqual([2, 7]);
    expect(document.activeElement).toBe(area);
    fireEvent.change(area, { target: { value: "typed" } });
    expect(area.value).toBe("typed");
  });

  it("Preview renders the Markdown like the site; empty says so; invalid is marked", async () => {
    const { unmount } = render(<Field initial={"## Rules\n- one"} />);
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: t.preview })));
    expect(screen.getByRole("button", { name: t.preview })).toHaveAttribute("aria-pressed", "true");
    const preview = screen.getByTestId("preview-hi");
    expect(preview.querySelector("h3, h2")).toHaveTextContent("Rules");
    expect(preview.querySelector("li")).toHaveTextContent("one");
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: t.write })));
    expect(screen.getByLabelText("Text")).toBeInTheDocument();
    unmount();
    render(<Field initial="bad" />);
    expect(screen.getByLabelText("Text")).toHaveAttribute("aria-invalid", "true");
    fireEvent.change(screen.getByLabelText("Text"), { target: { value: " " } });
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: t.preview })));
    expect(screen.getByTestId("preview-hi")).toHaveTextContent(t.empty);
  });

  it("with values: Insert token, a preview with today's values, and the problems listed (AC-T24)", async () => {
    vi.spyOn(window, "requestAnimationFrame").mockImplementation(() => 1);
    render(<Field initial="Warranty: " tokens />);
    const area = screen.getByLabelText("Text") as HTMLTextAreaElement;
    expect(screen.queryByTestId("lint-hi")).toBeNull();
    area.setSelectionRange(10, 10);
    const menu = screen.getByRole("combobox", { name: t.insertToken });
    expect(screen.getByRole("option", { name: "Warranty (days) · {{warranty_days}}" })).toBeInTheDocument();
    await act(async () => void fireEvent.change(menu, { target: { value: "warranty_days" } }));
    expect(area.value).toBe("Warranty: {{warranty_days}}");
    area.setSelectionRange(0, 8);
    await act(async () => void fireEvent.change(menu, { target: { value: "payment.online_enabled" } }));
    expect(area.value).toBe("{{#if payment.online_enabled}}Warranty{{/if}}: {{warranty_days}}");

    fireEvent.change(area, { target: { value: `Call {{support_phone}} {{nope}} {{#if x}} {{/if}}{{/if}} {{#if y}}\n${"x".repeat(700)}` } });
    const lint = screen.getByTestId("lint-hi");
    expect(lint).toHaveTextContent("Unknown token: nope");
    expect(lint).toHaveTextContent("Unknown token: x");
    expect(lint).toHaveTextContent(t.lintStray);
    expect(lint).toHaveTextContent(t.lintUnclosed);
    expect(lint).toHaveTextContent("Fill these before publishing: [OWNER: Support phone]");
    expect(lint).toHaveTextContent("Lines over 600 characters: 1.");
    fireEvent.change(area, { target: { value: "y".repeat(700) } });
    expect(screen.getByTestId("lint-hi")).not.toHaveTextContent("Fill these");

    fireEvent.change(area, { target: { value: "{{warranty_days}} days. {{support_phone}}" } });
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: t.preview })));
    expect(screen.getByTestId("preview-hi")).toHaveTextContent("30 days. [OWNER: Support phone]");
  });
});

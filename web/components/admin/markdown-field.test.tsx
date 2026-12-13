import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import en from "@/messages/en.json";
import { applyTool, MarkdownField } from "./markdown-field";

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

function Field({ initial = "" }: { initial?: string }) {
  const [value, setValue] = useState(initial);
  return <MarkdownField label="Text" lang="hi" value={value} onChange={setValue} invalid={initial === "bad"} t={t} />;
}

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
});

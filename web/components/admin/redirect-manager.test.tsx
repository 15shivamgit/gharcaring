import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import en from "@/messages/en.json";
import { RedirectManager, type RedirectView } from "./redirect-manager";

// AC-T21 (09 §7.11): add, edit, delete, CSV import and search on Website → Redirects.

type Result = { ok: true } | { ok: false; code: string };
const save = vi.fn(async (_id: string | null, _input: unknown): Promise<Result> => ({ ok: true }));
const remove = vi.fn(async (_id: string): Promise<Result> => ({ ok: true }));
const importCsv = vi.fn(async (_text: string): Promise<Result & Record<string, unknown>> => ({ ok: true, added: 2, updated: 1, problems: [{ line: 4, reason: "loop" }] }));
const t = en.admin.redirects;

const rows: RedirectView[] = [
  { id: "r1", from: "/services/ac-repair", to: "/services/ac-service", status: 301, source: "auto", hits: 3, lastHit: "19 Dec, 10:00 pm" },
  { id: "r2", from: "/old-offer", to: "/", status: 302, source: "manual", hits: 0, lastHit: null },
];

const view = (list = rows) => render(<RedirectManager rows={list} actions={{ save, remove, importCsv }} t={t} te={en.errors} />);
const click = (el: HTMLElement) => act(async () => void fireEvent.click(el));
const row = (from: string) => document.querySelector<HTMLElement>(`[data-from="${from}"]`)!;

beforeEach(() => {
  vi.clearAllMocks();
  Element.prototype.scrollIntoView = vi.fn();
  Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
});

describe("RedirectManager", () => {
  it("lists redirects with type, source and visits", () => {
    view();
    expect(screen.getByText("All redirects (2)")).toBeInTheDocument();
    const first = within(row("/services/ac-repair"));
    expect(first.getByText("/services/ac-service")).toBeInTheDocument();
    expect(first.getByText(t.sources.auto)).toBeInTheDocument();
    expect(first.getByText("3 visits")).toBeInTheDocument();
    expect(first.getByText("last 19 Dec, 10:00 pm")).toBeInTheDocument();
    expect(within(row("/old-offer")).getByText(t.never)).toBeInTheDocument();
  });

  it("adds a redirect; a refusal says why", async () => {
    view();
    fireEvent.change(screen.getByLabelText(t.from), { target: { value: "/a" } });
    fireEvent.change(screen.getByLabelText(t.to), { target: { value: "/b" } });
    fireEvent.change(screen.getByLabelText(t.status), { target: { value: "302" } });
    save.mockResolvedValueOnce({ ok: false, code: "REDIRECT_LOOP" });
    await click(screen.getByRole("button", { name: t.add }));
    expect(screen.getByText(en.errors.REDIRECT_LOOP)).toBeInTheDocument();
    await click(screen.getByRole("button", { name: t.add }));
    expect(save).toHaveBeenLastCalledWith(null, { from: "/a", to: "/b", status: 302 });
    expect(screen.getByText(t.added)).toBeInTheDocument();
    expect(screen.getByLabelText(t.from)).toHaveValue("");
  });

  it("edits one, or cancels the edit", async () => {
    view();
    await click(screen.getByRole("button", { name: "Edit redirect from /old-offer" }));
    expect(screen.getByRole("heading", { name: t.editTitle })).toBeInTheDocument();
    expect(screen.getByLabelText(t.from)).toHaveValue("/old-offer");
    expect(screen.getByLabelText(t.status)).toHaveValue("302");
    await click(screen.getByRole("button", { name: t.cancel }));
    expect(screen.getByRole("heading", { name: t.addTitle })).toBeInTheDocument();
    expect(screen.getByLabelText(t.to)).toHaveValue("");

    await click(screen.getByRole("button", { name: "Edit redirect from /old-offer" }));
    fireEvent.change(screen.getByLabelText(t.to), { target: { value: "/offers" } });
    await click(screen.getByRole("button", { name: t.save }));
    expect(save).toHaveBeenCalledWith("r2", { from: "/old-offer", to: "/offers", status: 302 });
    expect(screen.getByText(t.updated)).toBeInTheDocument();
  });

  it("deletes after a confirm; Keep backs out; deleting the one being edited clears the form", async () => {
    view();
    await click(screen.getByRole("button", { name: "Delete redirect from /old-offer" }));
    await click(screen.getByRole("button", { name: t.keep }));
    expect(remove).not.toHaveBeenCalled();

    await click(screen.getByRole("button", { name: "Delete redirect from /services/ac-repair" }));
    remove.mockResolvedValueOnce({ ok: false, code: "NOT_FOUND" });
    await click(screen.getByRole("button", { name: t.deleteYes }));
    expect(screen.getByText(en.errors.NOT_FOUND)).toBeInTheDocument();
    await click(screen.getByRole("button", { name: t.deleteYes }));
    expect(remove).toHaveBeenLastCalledWith("r1");
    expect(screen.getByText(t.deleted)).toBeInTheDocument();

    await click(screen.getByRole("button", { name: "Edit redirect from /old-offer" }));
    await click(screen.getByRole("button", { name: "Delete redirect from /old-offer" }));
    await click(screen.getByRole("button", { name: t.deleteYes }));
    expect(screen.getByLabelText(t.from)).toHaveValue("");
  });

  it("imports pasted lines or a file and lists the skipped lines", async () => {
    view();
    const file = new File(["/x,/y\n"], "redirects.csv", { type: "text/csv" });
    await act(async () => void fireEvent.change(screen.getByLabelText(t.importFile), { target: { files: [file] } }));
    await vi.waitFor(() => expect(screen.getByLabelText(t.importText)).toHaveValue("/x,/y\n"));
    await act(async () => void fireEvent.change(screen.getByLabelText(t.importFile), { target: { files: [] } }));
    await click(screen.getByRole("button", { name: t.importButton }));
    expect(importCsv).toHaveBeenCalledWith("/x,/y\n");
    const result = within(screen.getByTestId("redirect-import-result"));
    expect(result.getByText("Added 2, updated 1.")).toBeInTheDocument();
    expect(result.getByText("1 lines skipped:")).toBeInTheDocument();
    expect(result.getByText(`Line 4: ${t.reasons.loop}`)).toBeInTheDocument();
    expect(screen.getByLabelText(t.importText)).toHaveValue("");

    importCsv.mockResolvedValueOnce({ ok: true });
    fireEvent.change(screen.getByLabelText(t.importText), { target: { value: "/p,/q" } });
    await click(screen.getByRole("button", { name: t.importButton }));
    expect(screen.getByText("Added 0, updated 0.")).toBeInTheDocument();
    expect(screen.queryByText(/lines skipped/)).toBeNull();

    importCsv.mockResolvedValueOnce({ ok: false, code: "REDIRECT_TOO_MANY" });
    fireEvent.change(screen.getByLabelText(t.importText), { target: { value: "/p,/q" } });
    await click(screen.getByRole("button", { name: t.importButton }));
    expect(screen.getByText(en.errors.REDIRECT_TOO_MANY)).toBeInTheDocument();
  });

  it("searches both addresses; empty states", () => {
    view();
    const search = screen.getByPlaceholderText(t.search);
    fireEvent.change(search, { target: { value: "AC-SERVICE" } });
    expect(row("/services/ac-repair")).not.toBeNull();
    expect(row("/old-offer")).toBeNull();
    fireEvent.change(search, { target: { value: "/old" } });
    expect(row("/old-offer")).not.toBeNull();
    fireEvent.change(search, { target: { value: "zzz" } });
    expect(screen.getByText(t.noMatch)).toBeInTheDocument();
  });

  it("says when there are none", () => {
    view([]);
    expect(screen.getByText(t.empty)).toBeInTheDocument();
    expect(screen.queryByPlaceholderText(t.search)).toBeNull();
  });
});

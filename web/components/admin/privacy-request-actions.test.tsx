import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import en from "@/messages/en.json";
import { PrivacyRequestActions } from "./privacy-request-actions";
import { PrivacySlaChip } from "./privacy-sla-chip";

// AC-T16 (09 §6.8): closing a privacy request — done, delete the account, reject — and its SLA chip.

type Result = { ok: true } | { ok: false; code: string };
const completeAction = vi.fn(async (_id: string, _text: string): Promise<Result> => ({ ok: true }));
const deleteAction = vi.fn(async (_id: string, _text: string): Promise<Result> => ({ ok: true }));
const rejectAction = vi.fn(async (_id: string, _text: string): Promise<Result> => ({ ok: true }));
const t = en.admin.pr;
const te = en.errors;
const show = (type: "export" | "delete" | "correct") =>
  render(<PrivacyRequestActions id="r1" type={type} completeAction={completeAction} deleteAction={deleteAction} rejectAction={rejectAction} t={t} te={te} />);
const click = (name: string) => act(async () => void fireEvent.click(screen.getAllByRole("button", { name }).at(-1)!));

beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.removeAttribute("open");
    this.dispatchEvent(new Event("close"));
  };
});

beforeEach(() => {
  vi.clearAllMocks();
  Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
});

describe("PrivacyRequestActions", () => {
  it("export: Mark done with an optional note", async () => {
    show("export");
    expect(screen.queryByRole("button", { name: t.deleteAccount })).toBeNull();
    await click(t.markDone);
    expect(completeAction).toHaveBeenCalledWith("r1", "");
    fireEvent.change(screen.getByLabelText(t.note), { target: { value: "Sent by email" } });
    await click(t.markDone);
    expect(completeAction).toHaveBeenLastCalledWith("r1", "Sent by email");
    expect(screen.getByLabelText(t.note)).toHaveValue("");
  });

  it("correct: what changed is required; a refusal shows its reason", async () => {
    show("correct");
    await click(t.markDone);
    expect(completeAction).not.toHaveBeenCalled();
    expect(screen.getByText(t.needText)).toBeInTheDocument();
    expect(screen.getByLabelText(t.whatChanged)).toHaveAttribute("aria-invalid", "true");
    fireEvent.change(screen.getByLabelText(t.whatChanged), { target: { value: "Name spelling" } });
    expect(screen.queryByText(t.needText)).toBeNull();
    completeAction.mockResolvedValueOnce({ ok: false, code: "REQUEST_CLOSED" });
    await click(t.markDone);
    expect(completeAction).toHaveBeenCalledWith("r1", "Name spelling");
    expect(screen.getByText(te.REQUEST_CLOSED)).toBeInTheDocument();
  });

  it("delete: the dialog explains, an optional note, then deletes; a block shows in the dialog", async () => {
    show("delete");
    expect(screen.queryByRole("button", { name: t.markDone })).toBeNull();
    await click(t.deleteAccount);
    await act(async () => void fireEvent.click(screen.getAllByRole("button", { name: t.cancel })[0]!));
    expect(screen.queryByRole("dialog")).toBeNull();
    await click(t.deleteAccount);
    expect(screen.getByRole("dialog", { name: t.deleteConfirm })).toHaveTextContent(t.deleteStep);
    deleteAction.mockResolvedValueOnce({ ok: false, code: "ACTIVE_BOOKING" });
    await click(t.deleteAccount);
    expect(deleteAction).toHaveBeenCalledWith("r1", "");
    expect(screen.getByRole("dialog")).toHaveTextContent(te.ACTIVE_BOOKING);
    await click(t.deleteAccount);
    expect(deleteAction).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("reject: the reason is required; Cancel keeps it open", async () => {
    show("export");
    await click(t.reject);
    const dialog = screen.getByRole("dialog", { name: t.rejectConfirm });
    expect(dialog).toBeInTheDocument();
    await click(t.reject);
    expect(rejectAction).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(t.rejectReason), { target: { value: "Couldn't verify the caller" } });
    rejectAction.mockResolvedValueOnce({ ok: false, code: "REQUEST_CLOSED" });
    await click(t.reject);
    expect(screen.getByRole("dialog")).toHaveTextContent(te.REQUEST_CLOSED);
    await click(t.reject);
    expect(rejectAction).toHaveBeenCalledWith("r1", "Couldn't verify the caller");
    expect(screen.queryByRole("dialog")).toBeNull();
    await click(t.reject);
    await act(async () => void fireEvent.click(screen.getAllByRole("button", { name: t.cancel })[0]!));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("PrivacySlaChip", () => {
  const now = new Date("2026-12-19T10:00:00Z");
  const day = 24 * 60 * 60_000;
  const chip = (ms: number, status: "open" | "done" = "open") => {
    const view = render(<PrivacySlaChip dueAt={new Date(now.getTime() + ms)} status={status} now={now} locale="en" t={t} />);
    const text = view.container.textContent;
    const tone = view.container.querySelector("[data-tone]")?.getAttribute("data-tone") ?? null;
    view.unmount();
    return [text, tone];
  };
  it("days left, due today, overdue; closed shows the date", () => {
    expect(chip(20 * day)).toEqual(["20 days left", "ok"]);
    expect(chip(day)).toEqual(["1 day left", "soon"]);
    expect(chip(0)).toEqual(["Due today", "soon"]);
    expect(chip(-1)).toEqual(["Overdue by 1 day", "late"]);
    expect(chip(-3 * day)).toEqual(["Overdue by 3 days", "late"]);
    expect(chip(-3 * day, "done")).toEqual(["16 Dec 2026", null]);
  });
});

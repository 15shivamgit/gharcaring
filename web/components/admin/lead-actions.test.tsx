import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import en from "@/messages/en.json";
import { LeadAssign, LeadFollowUpForm, LeadNoteForm, LeadStatusControls, UnsubscribeButton } from "./lead-actions";

// AC-T23 (09 §6.7b): assign, status, follow-up and notes on a lead; Unsubscribe on a subscriber.

const l = en.admin.ld;
const te = en.errors;
const ok = async () => ({ ok: true as const });
const click = (el: HTMLElement) => act(async () => void fireEvent.click(el));
const submit = (el: HTMLElement) => act(async () => void fireEvent.submit(el));

beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.removeAttribute("open");
    this.dispatchEvent(new Event("close"));
  };
});
afterEach(() => {
  Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
});

const options = [
  { id: "me", name: "Asha" },
  { id: "u2", name: null },
];

describe("LeadAssign", () => {
  it("picks someone, or 'Assign to me'; unnamed staff show their id", async () => {
    const action = vi.fn(ok);
    render(<LeadAssign leadId="l1" assigneeId={null} meId="me" options={options} action={action} t={l} te={te} />);
    const box = screen.getByRole("combobox", { name: l.assignee });
    expect(within(box).getByRole("option", { name: "u2" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: l.assignSave })).toBeDisabled();
    fireEvent.change(box, { target: { value: "u2" } });
    await submit(box.closest("form")!);
    expect(action).toHaveBeenLastCalledWith("l1", "u2");
    expect(screen.getByRole("status")).toHaveTextContent(l.assignSaved);
    await click(screen.getByRole("button", { name: l.assignMe }));
    expect(action).toHaveBeenLastCalledWith("l1", "me");
    expect(box).toHaveValue("me");
  });

  it("no 'Assign to me' when it's already mine or I'm not an option; errors show", async () => {
    const action = vi.fn(async () => ({ ok: false as const, code: "VALIDATION" }));
    const { unmount } = render(<LeadAssign leadId="l1" assigneeId="me" meId="me" options={options} action={action} t={l} te={te} />);
    expect(screen.queryByRole("button", { name: l.assignMe })).toBeNull();
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "" } });
    await submit(screen.getByRole("combobox").closest("form")!);
    expect(action).toHaveBeenLastCalledWith("l1", "");
    expect(screen.getByRole("alert")).toHaveTextContent(te.VALIDATION);
    unmount();
    render(<LeadAssign leadId="l1" assigneeId={null} meId="x" options={options} action={action} t={l} te={te} />);
    expect(screen.queryByRole("button", { name: l.assignMe })).toBeNull();
  });
});

describe("LeadStatusControls", () => {
  it("new: mark contacted, or close with a reason", async () => {
    const action = vi.fn(ok);
    render(<LeadStatusControls leadId="l1" status="new" action={action} t={l} te={te} />);
    await click(screen.getByRole("button", { name: l.markContacted }));
    expect(action).toHaveBeenLastCalledWith("l1", "contacted", "");
    expect(screen.getByRole("status")).toHaveTextContent(l.contactedDone);

    await click(screen.getByRole("button", { name: l.close }));
    const dialog = screen.getByRole("dialog", { name: l.closeTitle });
    fireEvent.change(within(dialog).getByLabelText(l.reasonLabel), { target: { value: "Not in our area" } });
    await click(within(dialog).getByRole("button", { name: l.closeConfirm }));
    expect(action).toHaveBeenLastCalledWith("l1", "closed", "Not in our area");
    expect(screen.getByRole("status")).toHaveTextContent(l.closedDone);
  });

  it("contacted: only Close; a failed close shows its error in the dialog", async () => {
    const action = vi.fn(async () => ({ ok: false as const, code: "INVALID_TRANSITION" }));
    render(<LeadStatusControls leadId="l1" status="contacted" action={action} t={l} te={te} />);
    expect(screen.queryByRole("button", { name: l.markContacted })).toBeNull();
    await click(screen.getByRole("button", { name: l.close }));
    const dialog = screen.getByRole("dialog", { name: l.closeTitle });
    fireEvent.change(within(dialog).getByLabelText(l.reasonLabel), { target: { value: "Duplicate lead" } });
    await click(within(dialog).getByRole("button", { name: l.closeConfirm }));
    expect(within(dialog).getByRole("alert")).toHaveTextContent(te.INVALID_TRANSITION);
  });

  it("closed: Reopen (an error shows under it); converted: nothing", async () => {
    const action = vi.fn(async () => ({ ok: false as const, code: "SOMETHING_NEW" }));
    const { unmount } = render(<LeadStatusControls leadId="l1" status="closed" action={action} t={l} te={te} />);
    await click(screen.getByRole("button", { name: l.reopen }));
    expect(action).toHaveBeenLastCalledWith("l1", "contacted", "");
    expect(screen.getByRole("alert")).toHaveTextContent(te.generic);
    action.mockResolvedValueOnce({ ok: true } as never);
    await click(screen.getByRole("button", { name: l.reopen }));
    expect(screen.getByRole("status")).toHaveTextContent(l.reopened);
    unmount();
    const { container } = render(<LeadStatusControls leadId="l1" status="converted" action={action} t={l} te={te} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe("LeadFollowUpForm", () => {
  it("sends the India-time value; empty does nothing; errors show", async () => {
    const action = vi.fn(ok);
    const { unmount } = render(<LeadFollowUpForm leadId="l1" current={null} min="2026-12-08T12:00" action={action} t={l} te={te} />);
    const input = screen.getByLabelText(l.followUpLabel);
    expect(input).toHaveAttribute("min", "2026-12-08T12:00");
    await submit(input.closest("form")!);
    expect(action).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: "2026-12-09T10:30" } });
    await submit(input.closest("form")!);
    expect(action).toHaveBeenLastCalledWith("l1", "2026-12-09T10:30");
    expect(screen.getByRole("status")).toHaveTextContent(l.followUpSaved);
    unmount();

    const failing = vi.fn(async () => ({ ok: false as const, code: "VALIDATION" }));
    render(<LeadFollowUpForm leadId="l1" current="2026-12-10T09:00" min="2026-12-08T12:00" action={failing} t={l} te={te} />);
    expect(screen.getByLabelText(l.followUpLabel)).toHaveValue("2026-12-10T09:00");
    await submit(screen.getByLabelText(l.followUpLabel).closest("form")!);
    expect(screen.getByRole("alert")).toHaveTextContent(te.VALIDATION);
  });
});

describe("LeadNoteForm", () => {
  it("saves a note and clears the box; blank is not sent; offline shows the network error", async () => {
    const action = vi.fn(ok);
    render(<LeadNoteForm leadId="l1" action={action} t={l} te={te} />);
    const box = screen.getByLabelText(l.noteLabel);
    await submit(box.closest("form")!);
    expect(action).not.toHaveBeenCalled();
    fireEvent.change(box, { target: { value: "Called, will visit Monday" } });
    expect(screen.getByText("25/1000")).toBeInTheDocument();
    await submit(box.closest("form")!);
    expect(action).toHaveBeenLastCalledWith("l1", "Called, will visit Monday");
    expect(box).toHaveValue("");
    expect(screen.getByRole("status")).toHaveTextContent(l.noteSaved);

    action.mockRejectedValueOnce(new Error("offline"));
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
    fireEvent.change(box, { target: { value: "again" } });
    await submit(box.closest("form")!);
    expect(screen.getByRole("alert")).toHaveTextContent(te.network);
  });

  it("a thrown call while online is the generic error", async () => {
    const action = vi.fn(async () => {
      throw new Error("boom");
    });
    render(<LeadNoteForm leadId="l1" action={action} t={l} te={te} />);
    fireEvent.change(screen.getByLabelText(l.noteLabel), { target: { value: "x" } });
    await submit(screen.getByLabelText(l.noteLabel).closest("form")!);
    expect(screen.getByRole("alert")).toHaveTextContent(te.generic);
  });
});

describe("UnsubscribeButton", () => {
  const s = en.admin.sub;
  it("asks first; Cancel keeps it; Yes calls the action", async () => {
    const action = vi.fn(ok);
    render(<UnsubscribeButton subscriberId="s1" label="Unsubscribe 98•••••210" action={action} t={s} te={te} />);
    await click(screen.getByRole("button", { name: "Unsubscribe 98•••••210" }));
    await click(screen.getByRole("button", { name: s.keep }));
    expect(action).not.toHaveBeenCalled();
    await click(screen.getByRole("button", { name: "Unsubscribe 98•••••210" }));
    await click(screen.getByRole("button", { name: s.unsubscribeConfirm }));
    expect(action).toHaveBeenCalledWith("s1");
    expect(screen.getByRole("button", { name: "Unsubscribe 98•••••210" })).toBeInTheDocument();
  });

  it("shows an error", async () => {
    const action = vi.fn(async () => ({ ok: false as const, code: "NOT_FOUND" }));
    render(<UnsubscribeButton subscriberId="s1" label="x" action={action} t={s} te={te} />);
    await click(screen.getByRole("button", { name: "x" }));
    await click(screen.getByRole("button", { name: s.unsubscribeConfirm }));
    expect(screen.getByRole("alert")).toHaveTextContent(te.NOT_FOUND);
  });
});

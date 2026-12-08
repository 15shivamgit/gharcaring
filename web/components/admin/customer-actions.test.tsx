import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import en from "@/messages/en.json";
import { CustomerBlockButton, CustomerNoteForm, CustomerTags } from "./customer-actions";

// AC-T05 (09 §6.2): tags, internal notes and block / unblock on a customer's profile.

const c = en.admin.cu;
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
afterEach(() => vi.unstubAllGlobals());

describe("CustomerTags", () => {
  it("adds a normalised tag, a suggestion, and removes one", async () => {
    const action = vi.fn(ok);
    render(<CustomerTags customerId="u1" tags={["vip"]} canEdit action={action} t={c} te={te} />);
    expect(screen.getByText("VIP")).toBeInTheDocument();
    // vip is already there, so only the other built-ins are suggested.
    expect(screen.queryByRole("button", { name: "+ VIP" })).toBeNull();

    const box = screen.getByRole("textbox", { name: c.addTag });
    fireEvent.change(box, { target: { value: " Bulk Order " } });
    await submit(box.closest("form")!);
    expect(action).toHaveBeenLastCalledWith("u1", ["vip", "bulk-order"]);
    expect(box).toHaveValue("");
    expect(screen.getByRole("status")).toHaveTextContent(c.tagsSaved);

    await click(screen.getByRole("button", { name: `+ ${c.tagLabels.corporate}` }));
    expect(action).toHaveBeenLastCalledWith("u1", ["vip", "corporate"]);

    await click(screen.getByRole("button", { name: `Remove tag VIP` }));
    expect(action).toHaveBeenLastCalledWith("u1", []);
  });

  it("refuses bad, duplicate and too many tags without calling the server", async () => {
    const action = vi.fn(ok);
    const many = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"];
    const { unmount } = render(<CustomerTags customerId="u1" tags={many} canEdit action={action} t={c} te={te} />);
    const box = screen.getByRole("textbox", { name: c.addTag });
    fireEvent.change(box, { target: { value: "ok!" } });
    await submit(box.closest("form")!);
    expect(screen.getByRole("alert")).toHaveTextContent(c.tagInvalid);
    // Typing clears the error.
    fireEvent.change(box, { target: { value: "a" } });
    expect(screen.queryByRole("alert")).toBeNull();
    await submit(box.closest("form")!);
    expect(box).toHaveValue("");
    fireEvent.change(box, { target: { value: "k" } });
    await submit(box.closest("form")!);
    expect(screen.getByRole("alert")).toHaveTextContent(c.tagLimit);
    expect(action).not.toHaveBeenCalled();
    unmount();

    // All built-ins present: no suggestions.
    render(<CustomerTags customerId="u1" tags={["vip", "corporate", "frequent_canceller"]} canEdit action={action} t={c} te={te} />);
    expect(screen.queryByText(`${c.suggestions}:`)).toBeNull();
  });

  it("read-only without customer.note; empty list", () => {
    const { unmount } = render(<CustomerTags customerId="u1" tags={["bulk-order"]} canEdit={false} action={ok} t={c} te={te} />);
    expect(screen.getByText("bulk-order")).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
    unmount();
    render(<CustomerTags customerId="u1" tags={[]} canEdit={false} action={ok} t={c} te={te} />);
    expect(screen.getByText(c.noTags)).toBeInTheDocument();
  });

  it("shows the server's error, a denied answer and a failed call", async () => {
    const answers = [
      async () => ({ ok: false as const, code: "VALIDATION" as const }),
      async () => ({ ok: false as const, code: "SOMETHING_NEW" as never }),
      async () => {
        throw new Error("down");
      },
    ];
    for (const answer of answers) {
      const { unmount } = render(<CustomerTags customerId="u1" tags={[]} canEdit action={answer} t={c} te={te} />);
      await click(screen.getByRole("button", { name: "+ VIP" }));
      expect(screen.getByRole("alert")).toHaveTextContent(answer === answers[0] ? te.VALIDATION : te.generic);
      expect(screen.queryByRole("status")).toBeNull();
      unmount();
    }
    vi.stubGlobal("navigator", { ...navigator, onLine: false });
    render(<CustomerTags customerId="u1" tags={[]} canEdit action={answers[2]!} t={c} te={te} />);
    await click(screen.getByRole("button", { name: "+ VIP" }));
    expect(screen.getByRole("alert")).toHaveTextContent(te.network);
  });

  it("one save at a time", async () => {
    let finish: (v: { ok: true }) => void = () => {};
    const action = vi.fn(() => new Promise<{ ok: true }>((resolve) => (finish = resolve)));
    render(<CustomerTags customerId="u1" tags={[]} canEdit action={action} t={c} te={te} />);
    const box = screen.getByRole("textbox", { name: c.addTag });
    fireEvent.change(box, { target: { value: "x" } });
    const form = box.closest("form")!;
    await submit(form);
    await submit(form);
    expect(action).toHaveBeenCalledTimes(1);
    await act(async () => finish({ ok: true }));
  });
});

describe("CustomerNoteForm", () => {
  it("saves a note, clears the box and counts characters", async () => {
    const action = vi.fn(ok);
    render(<CustomerNoteForm customerId="u1" action={action} t={c} te={te} />);
    const box = screen.getByRole("textbox", { name: c.noteLabel });
    const save = screen.getByRole("button", { name: c.noteSave });
    expect(save).toBeDisabled();
    // Blank: nothing is sent.
    await submit(box.closest("form")!);
    expect(action).not.toHaveBeenCalled();
    fireEvent.change(box, { target: { value: "Called twice, prefers evenings" } });
    expect(screen.getByText("30/1000")).toBeInTheDocument();
    await click(save);
    expect(action).toHaveBeenCalledWith("u1", "Called twice, prefers evenings");
    expect(box).toHaveValue("");
    expect(screen.getByRole("status")).toHaveTextContent(c.noteSaved);
    fireEvent.change(box, { target: { value: "x" } });
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("keeps the text when the server refuses", async () => {
    render(<CustomerNoteForm customerId="u1" action={async () => ({ ok: false, code: "FORBIDDEN" })} t={c} te={te} />);
    const box = screen.getByRole("textbox", { name: c.noteLabel });
    fireEvent.change(box, { target: { value: "note" } });
    await submit(box.closest("form")!);
    expect(screen.getByRole("alert")).toHaveTextContent(te.FORBIDDEN);
    expect(box).toHaveValue("note");
  });
});

describe("CustomerBlockButton", () => {
  it("blocks with a reason", async () => {
    const action = vi.fn(ok);
    render(<CustomerBlockButton customerId="u1" blocked={false} action={action} t={c} te={te} />);
    await click(screen.getByRole("button", { name: c.block }));
    const dialog = screen.getByRole("dialog", { name: c.blockTitle });
    expect(dialog).toHaveTextContent(c.blockBody);
    // Too short a reason is refused in the dialog.
    fireEvent.change(within(dialog).getByRole("textbox", { name: c.reasonLabel }), { target: { value: "bad" } });
    await click(within(dialog).getByRole("button", { name: c.blockConfirm }));
    expect(action).not.toHaveBeenCalled();
    expect(within(dialog).getByRole("alert")).toHaveTextContent(c.reasonNeeded);
    fireEvent.change(within(dialog).getByRole("textbox", { name: c.reasonLabel }), { target: { value: "Abusive to technicians" } });
    await click(within(dialog).getByRole("button", { name: c.blockConfirm }));
    expect(action).toHaveBeenCalledWith("u1", true, "Abusive to technicians");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("status")).toHaveTextContent(c.blockedDone);
  });

  it("unblocks; a refusal stays in the dialog until it is closed", async () => {
    const action = vi.fn(async () => ({ ok: false as const, code: "NOT_FOUND" as const }));
    const { rerender } = render(<CustomerBlockButton customerId="u1" blocked action={action} t={c} te={te} />);
    await click(screen.getByRole("button", { name: c.unblock }));
    const dialog = screen.getByRole("dialog", { name: c.unblockTitle });
    fireEvent.change(within(dialog).getByRole("textbox", { name: c.reasonLabel }), { target: { value: "Spoke to them" } });
    await click(within(dialog).getByRole("button", { name: c.unblockConfirm }));
    expect(action).toHaveBeenCalledWith("u1", false, "Spoke to them");
    expect(within(dialog).getByRole("alert")).toHaveTextContent(te.NOT_FOUND);
    await click(within(dialog).getByRole("button", { name: c.keep }));
    expect(screen.queryByRole("dialog")).toBeNull();

    action.mockImplementation(ok as never);
    await click(screen.getByRole("button", { name: c.unblock }));
    expect(screen.getByRole("dialog")).not.toHaveTextContent(te.NOT_FOUND);
    fireEvent.change(screen.getByRole("textbox", { name: c.reasonLabel }), { target: { value: "Spoke to them" } });
    await click(screen.getByRole("button", { name: c.unblockConfirm }));
    expect(screen.getByRole("status")).toHaveTextContent(c.unblockedDone);
    // After the refresh the button flips.
    rerender(<CustomerBlockButton customerId="u1" blocked={false} action={action} t={c} te={te} />);
    expect(screen.getByRole("button", { name: c.block })).toBeInTheDocument();
  });
});

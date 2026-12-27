import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import en from "@/messages/en.json";
import type { ChatBlockState } from "@/lib/chat/thread";
import { BlockedNote, BlockSheet } from "./block";

// P9-T14 (06 §19.6): "Block Raju?" says what happens before it does; "You blocked Raju…" with Unblock.

type Result = ({ ok: true } & ChatBlockState) | { ok: false; code: string };
const actions = vi.hoisted(() => ({ setChatBlockAction: vi.fn() }));
vi.mock("@/lib/actions/chat", () => actions);

const t = en.chat;
const raju = { name: "Raju", assignedAt: 1_798_347_600_000 };
const onClose = vi.fn();
const onChange = vi.fn();
const sheet = (props: Partial<Parameters<typeof BlockSheet>[0]> = {}) => (
  <BlockSheet bookingId="b1" audience="customer" peer={raju} onClose={onClose} onChange={onChange} t={t} te={en.errors} {...props} />
);
const press = (name: string) => act(async () => void fireEvent.click(screen.getByRole("button", { name })));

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

beforeEach(() => vi.resetAllMocks());

describe("BlockSheet", () => {
  it("tells a customer what a block does, what stays, how to undo it and who gets to know; closed without a person", () => {
    const view = render(sheet());
    expect(screen.getByRole("heading", { name: "Block Raju?" })).toBeInTheDocument();
    expect(within(screen.getByTestId("chat-block")).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "This chat closes for both of you, in later bookings too.",
      "Your new bookings won't go to Raju automatically.",
      "A booking Raju already has stays as it is, and calls still work. To get another technician for it, call GharCare.",
      "You can unblock Raju at any time, here or in your profile.",
      "We won't tell Raju. GharCare staff can see it.",
    ]);
    view.rerender(sheet({ peer: null }));
    expect(screen.queryByTestId("chat-block")).toBeNull();
    expect(document.querySelector("dialog")).not.toHaveAttribute("open");
  });

  it("a technician reads it from their side", () => {
    render(sheet({ audience: "technician", peer: { name: "Sita", assignedAt: null } }));
    expect(screen.getByText("Sita's new bookings won't be offered to you.")).toBeInTheDocument();
    expect(screen.getByText("A job you already have from Sita stays as it is, and calls still work. If something is wrong, call GharCare.")).toBeInTheDocument();
    expect(screen.queryByText(/another technician/)).toBeNull();
  });

  it("Block is sent once, for the assignment the page shows, and hands on what the server left", async () => {
    let finish: (r: Result) => void = () => undefined;
    actions.setChatBlockAction.mockImplementationOnce(() => new Promise<Result>((r) => (finish = r)));
    render(sheet());
    await press(t.block.submit);
    expect(screen.getByRole("button", { name: t.block.pending })).toBeDisabled();
    expect(screen.getByRole("button", { name: t.block.cancel })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: t.block.pending }));
    expect(actions.setChatBlockAction).toHaveBeenCalledExactlyOnceWith("b1", { blocked: true, assignedAt: raju.assignedAt });
    await act(async () => finish({ ok: true, open: false, blockedByMe: true }));
    expect(onChange).toHaveBeenCalledExactlyOnceWith(raju, expect.objectContaining({ open: false, blockedByMe: true }));
  });

  it("says when the technician has changed; other refusals use the shared words", async () => {
    actions.setChatBlockAction.mockResolvedValueOnce({ ok: false, code: "NOT_FOUND" }).mockResolvedValueOnce({ ok: false, code: "UNAUTHENTICATED" }).mockRejectedValueOnce(new Error("offline"));
    render(sheet());
    await press(t.block.submit);
    expect(screen.getByRole("alert")).toHaveTextContent(t.block.changed);
    await press(t.block.submit);
    expect(screen.getByRole("alert")).toHaveTextContent(en.errors.UNAUTHENTICATED);
    await press(t.block.submit);
    expect(screen.getByRole("alert")).toHaveTextContent(en.errors.generic);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("Cancel and Close change nothing", () => {
    render(sheet());
    fireEvent.click(screen.getByRole("button", { name: t.block.cancel }));
    fireEvent.click(screen.getByRole("button", { name: t.block.close }));
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(actions.setChatBlockAction).not.toHaveBeenCalled();
  });
});

describe("BlockedNote", () => {
  it("says who is blocked; Unblock undoes it and hands on the chat's state", async () => {
    let finish: (r: Result) => void = () => undefined;
    actions.setChatBlockAction.mockImplementationOnce(() => new Promise<Result>((r) => (finish = r)));
    render(<BlockedNote bookingId="b1" peer={raju} onChange={onChange} t={t} te={en.errors} />);
    expect(screen.getByText("You blocked Raju. This chat is closed for both of you.")).toBeInTheDocument();
    await press("Unblock Raju");
    expect(screen.getByRole("button", { name: t.block.unblocking })).toBeDisabled();
    expect(actions.setChatBlockAction).toHaveBeenCalledExactlyOnceWith("b1", { blocked: false, assignedAt: raju.assignedAt });
    await act(async () => finish({ ok: true, open: true, blockedByMe: false }));
    expect(onChange).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ open: true, blockedByMe: false }));
  });

  it("a failure is shown above the button, which stays", async () => {
    actions.setChatBlockAction.mockResolvedValueOnce({ ok: false, code: "NOT_FOUND" });
    render(<BlockedNote bookingId="b1" peer={raju} onChange={onChange} t={t} te={en.errors} />);
    await press("Unblock Raju");
    expect(screen.getByRole("alert")).toHaveTextContent(t.block.changed);
    expect(screen.getByRole("button", { name: "Unblock Raju" })).toBeEnabled();
    expect(onChange).not.toHaveBeenCalled();
  });
});

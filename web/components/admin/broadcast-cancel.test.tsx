import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import en from "@/messages/en.json";
import { BroadcastCancel } from "./broadcast-cancel";

// AC-T08 (09 §6.6): cancelling a scheduled broadcast.

type Result = { ok: true } | { ok: false; code: string };
const actions = vi.hoisted(() => ({ cancelBroadcastAction: vi.fn(async (..._args: unknown[]): Promise<Result> => ({ ok: true })) }));
vi.mock("@/lib/actions/admin-comms", () => actions);

const t = en.admin.comms;
const click = (name: string | RegExp, scope: HTMLElement = document.body) => act(async () => void fireEvent.click(within(scope).getByRole("button", { name })));

beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.removeAttribute("open");
    this.dispatchEvent(new Event("close"));
  };
});

beforeEach(() => vi.clearAllMocks());

describe("BroadcastCancel", () => {
  it("asks first; Keep it does nothing; a refusal shows; then it cancels", async () => {
    render(<BroadcastCancel id="b1" title="Training on Sunday" t={t} te={en.errors} />);
    await click(`${t.cancelBroadcast}: Training on Sunday`);
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent("Training on Sunday");
    await click(t.keep, dialog);
    expect(dialog).not.toHaveAttribute("open");
    await click(`${t.cancelBroadcast}: Training on Sunday`);
    actions.cancelBroadcastAction.mockResolvedValueOnce({ ok: false, code: "NOT_ALLOWED" });
    await click(t.confirmCancel, dialog);
    expect(within(dialog).getByRole("alert")).toHaveTextContent(en.errors.NOT_ALLOWED);
    await click(t.confirmCancel, dialog);
    expect(actions.cancelBroadcastAction).toHaveBeenLastCalledWith("b1");
    expect(dialog).not.toHaveAttribute("open");
  });

  it("a spinner while it runs", async () => {
    let finish: (r: Result) => void = () => {};
    actions.cancelBroadcastAction.mockImplementationOnce(() => new Promise<Result>((resolve) => (finish = resolve)));
    render(<BroadcastCancel id="b1" title="X" t={t} te={en.errors} />);
    await click(`${t.cancelBroadcast}: X`);
    await click(t.confirmCancel);
    expect(screen.getByRole("button", { name: t.confirmCancel })).toBeDisabled();
    await act(async () => finish({ ok: true }));
  });
});

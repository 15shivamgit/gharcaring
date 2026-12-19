import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import en from "@/messages/en.json";
import { StaffAccessActions } from "./staff-access-actions";

// AC-T17 (09 §6.8): deactivate / reactivate a staff member, reset their two-step sign-in.

type Result = { ok: true } | { ok: false; code: string };
const deactivateAction = vi.fn(async (_id: string, _reason: string): Promise<Result> => ({ ok: true }));
const reactivateAction = vi.fn(async (_id: string): Promise<Result> => ({ ok: true }));
const resetMfaAction = vi.fn(async (_id: string, _reason: string): Promise<Result> => ({ ok: true }));
const t = en.admin.sf;
const te = en.errors;
const show = (isActive: boolean, mfaEnabled: boolean) =>
  render(
    <StaffAccessActions
      userId="u2"
      isActive={isActive}
      mfaEnabled={mfaEnabled}
      deactivateAction={deactivateAction}
      reactivateAction={reactivateAction}
      resetMfaAction={resetMfaAction}
      t={t}
      te={te}
    />,
  );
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

describe("StaffAccessActions", () => {
  it("deactivate: the reason is required; a refusal shows in the dialog; Cancel closes it", async () => {
    show(true, false);
    expect(screen.queryByRole("button", { name: t.resetMfa })).toBeNull();
    await click(t.deactivate);
    expect(screen.getByRole("dialog", { name: t.deactivateConfirm })).toHaveTextContent(t.deactivateBody);
    await click(t.deactivate);
    expect(deactivateAction).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(t.reason), { target: { value: "Left the company" } });
    deactivateAction.mockResolvedValueOnce({ ok: false, code: "LAST_SUPER_ADMIN" });
    await click(t.deactivate);
    expect(screen.getByRole("dialog")).toHaveTextContent(te.LAST_SUPER_ADMIN);
    await click(t.deactivate);
    expect(deactivateAction).toHaveBeenLastCalledWith("u2", "Left the company");
    expect(screen.queryByRole("dialog")).toBeNull();
    await click(t.deactivate);
    await act(async () => void fireEvent.click(screen.getAllByRole("button", { name: t.cancel })[0]!));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("reactivate: one click; a refusal shows under the buttons", async () => {
    show(false, false);
    reactivateAction.mockResolvedValueOnce({ ok: false, code: "CANT_CHANGE_SELF" });
    await click(t.reactivate);
    expect(screen.getByText(te.CANT_CHANGE_SELF)).toBeInTheDocument();
    await click(t.reactivate);
    expect(reactivateAction).toHaveBeenLastCalledWith("u2");
    expect(screen.getByText(t.reactivated)).toBeInTheDocument();
  });

  it("reset two-step sign-in: explains, needs the reason, then says what happens next", async () => {
    show(true, true);
    await click(t.resetMfa);
    await act(async () => void fireEvent.click(screen.getAllByRole("button", { name: t.cancel })[0]!));
    expect(screen.queryByRole("dialog")).toBeNull();
    await click(t.resetMfa);
    expect(screen.getByRole("dialog", { name: t.resetMfaConfirm })).toHaveTextContent(t.resetMfaBody);
    fireEvent.change(screen.getByLabelText(t.reason), { target: { value: "Lost phone" } });
    await click(t.resetMfa);
    expect(resetMfaAction).toHaveBeenCalledWith("u2", "Lost phone");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByText(t.resetDone)).toBeInTheDocument();
  });
});

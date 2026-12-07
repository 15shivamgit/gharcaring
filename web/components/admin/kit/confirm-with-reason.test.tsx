import { beforeAll, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import en from "@/messages/en.json";
import { ConfirmWithReason } from "./confirm-with-reason";

// AC-T02 (09 §5 Actions): destructive actions need a reason.

beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.removeAttribute("open");
    this.dispatchEvent(new Event("close"));
  };
});

const b = en.admin.bk;
function dialog(props: Partial<Parameters<typeof ConfirmWithReason>[0]> = {}) {
  const base = {
    open: true,
    onClose: vi.fn(),
    onConfirm: vi.fn(),
    title: b.cancelTitle,
    body: b.cancelBody,
    reasonLabel: b.reasonRequired,
    reasonNeeded: b.reasonNeeded,
    confirmLabel: b.cancelConfirm,
    keepLabel: b.keep,
    pendingLabel: b.saving,
    closeLabel: b.close,
  };
  return { ...base, ...props };
}
const confirm = () => fireEvent.click(screen.getByRole("button", { name: b.cancelConfirm }));
const reason = () => screen.getByLabelText(b.reasonRequired);

describe("ConfirmWithReason", () => {
  it("no reason: says so and doesn't confirm; with one: confirms the trimmed text", () => {
    const props = dialog();
    render(<ConfirmWithReason {...props} />);
    expect(screen.getByRole("dialog", { name: b.cancelTitle })).toHaveTextContent(b.cancelBody);
    confirm();
    expect(screen.getByRole("alert")).toHaveTextContent(b.reasonNeeded);
    expect(reason()).toHaveAttribute("aria-invalid", "true");
    expect(props.onConfirm).not.toHaveBeenCalled();

    fireEvent.change(reason(), { target: { value: "  Customer called  " } });
    expect(screen.queryByRole("alert")).toBeNull();
    confirm();
    expect(props.onConfirm).toHaveBeenCalledWith("Customer called");
  });

  it("minLength counts trimmed characters; the action's error shows; Keep closes", () => {
    const props = dialog({ minLength: 5, error: <p role="alert">Server said no</p>, body: undefined });
    render(<ConfirmWithReason {...props} />);
    fireEvent.change(reason(), { target: { value: " abc " } });
    confirm();
    expect(screen.getByRole("alert")).toHaveTextContent(b.reasonNeeded);
    fireEvent.change(reason(), { target: { value: "abcde" } });
    expect(screen.getByRole("alert")).toHaveTextContent("Server said no");
    fireEvent.click(screen.getByRole("button", { name: b.keep }));
    expect(props.onClose).toHaveBeenCalled();
  });

  it("pending: busy label, both buttons off", () => {
    render(<ConfirmWithReason {...dialog({ pending: true })} />);
    expect(screen.getByRole("button", { name: b.saving })).toBeDisabled();
    expect(screen.getByRole("button", { name: b.keep })).toBeDisabled();
  });

  it("the reason starts empty each time it opens", () => {
    const props = dialog({ open: false });
    const { rerender } = render(<ConfirmWithReason {...props} />);
    rerender(<ConfirmWithReason {...props} open />);
    fireEvent.change(reason(), { target: { value: "first" } });
    confirm();
    rerender(<ConfirmWithReason {...props} open={false} />);
    rerender(<ConfirmWithReason {...props} open />);
    expect(reason()).toHaveValue("");
  });
});

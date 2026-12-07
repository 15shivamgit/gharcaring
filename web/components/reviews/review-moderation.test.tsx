import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import en from "@/messages/en.json";
import { ReviewModeration } from "./review-moderation";

// P6-T07: staff Hide (with an optional reason) / Show on a review.

const actions = vi.hoisted(() => ({ setReviewHiddenAction: vi.fn(async (..._args: unknown[]) => ({ ok: true }) as { ok: true } | { ok: false; code: string }) }));
vi.mock("@/lib/actions/admin-reviews", () => actions);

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

const p = en.admin.pt;
const click = (name: string) => act(async () => void fireEvent.click(screen.getByRole("button", { name })));

beforeEach(() => {
  vi.clearAllMocks();
  Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
});

describe("ReviewModeration", () => {
  it("Hide opens a sheet; the reason goes with it; then “hidden”", async () => {
    render(<ReviewModeration bookingId="b1" hidden={false} t={p} te={en.errors} />);
    await click(p.reviewHide);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByText(p.reviewHideBody)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(p.reviewHideReason), { target: { value: "Abusive language" } });
    await click(p.reviewHideConfirm);
    expect(actions.setReviewHiddenAction).toHaveBeenCalledWith("b1", true, "Abusive language");
    expect(screen.getByRole("status")).toHaveTextContent(p.reviewDoneHidden);
  });

  it("a hidden one: Show is one tap", async () => {
    render(<ReviewModeration bookingId="b2" hidden t={p} te={en.errors} />);
    await click(p.reviewShow);
    expect(actions.setReviewHiddenAction).toHaveBeenCalledWith("b2", false, null);
    expect(screen.getByRole("status")).toHaveTextContent(p.reviewDoneShown);
  });

  it("errors: the code's message in the sheet or under the button; offline; an unknown code", async () => {
    render(<ReviewModeration bookingId="b1" hidden={false} t={p} te={en.errors} />);
    await click(p.reviewHide);
    actions.setReviewHiddenAction.mockResolvedValueOnce({ ok: false, code: "NOT_FOUND" });
    await click(p.reviewHideConfirm);
    expect(screen.getByRole("dialog")).toHaveTextContent(en.errors.NOT_FOUND);
    actions.setReviewHiddenAction.mockResolvedValueOnce({ ok: false, code: "SOMETHING_NEW" });
    await click(p.reviewHideConfirm);
    expect(screen.getByRole("dialog")).toHaveTextContent(en.errors.generic);
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
    actions.setReviewHiddenAction.mockRejectedValueOnce(new Error("offline"));
    await click(p.reviewHideConfirm);
    expect(screen.getByRole("dialog")).toHaveTextContent(en.errors.network);
    await click(p.close);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByText(en.errors.network)).toBeInTheDocument();

    Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
    actions.setReviewHiddenAction.mockRejectedValueOnce(new Error("down"));
    const shown = render(<ReviewModeration bookingId="b3" hidden t={p} te={en.errors} />);
    await act(async () => void fireEvent.click(shown.getByRole("button", { name: p.reviewShow })));
    expect(shown.getAllByText(en.errors.generic).length).toBeGreaterThan(0);
  });

  it("one request at a time", async () => {
    let answer: (v: { ok: true }) => void = () => undefined;
    actions.setReviewHiddenAction.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    render(<ReviewModeration bookingId="b2" hidden t={p} te={en.errors} />);
    const button = screen.getByRole("button", { name: p.reviewShow });
    await act(async () => {
      fireEvent.click(button);
      fireEvent.click(button);
    });
    expect(actions.setReviewHiddenAction).toHaveBeenCalledTimes(1);
    await act(async () => answer({ ok: true }));
  });
});

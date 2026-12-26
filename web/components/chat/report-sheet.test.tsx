import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import en from "@/messages/en.json";
import type { ThreadItem } from "@/lib/chat/thread";
import { ReportSheet } from "./report-sheet";

// P9-T13 (06 §19.5): "Report this message" — the quote, one reason, what each answer shows.

type Result = { ok: true } | { ok: false; code: string };
const actions = vi.hoisted(() => ({ reportChatMessageAction: vi.fn() }));
vi.mock("@/lib/actions/chat", () => actions);

const t = en.chat;
const message: ThreadItem = { id: "m1", from: "technician", text: "Pay me directly", sentAt: "2026-12-27T05:00:00.000Z" };
const onClose = vi.fn();
const onReported = vi.fn();
const sheet = (props: Partial<Parameters<typeof ReportSheet>[0]> = {}) => <ReportSheet bookingId="b1" message={message} onClose={onClose} onReported={onReported} t={t} te={en.errors} {...props} />;
const submit = () => act(async () => void fireEvent.click(screen.getByRole("button", { name: t.report.submit })));
const pick = (reason: keyof typeof t.report.reasons) => fireEvent.click(screen.getByRole("radio", { name: t.report.reasons[reason] }));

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

describe("ReportSheet", () => {
  it("quotes the message (a photo without words as Photo) and says who will read it; closed without one", () => {
    const view = render(sheet());
    expect(screen.getByRole("heading", { name: t.report.title })).toBeInTheDocument();
    expect(screen.getByTestId("chat-report")).toHaveTextContent("Pay me directly");
    expect(screen.getByText(t.report.note)).toBeInTheDocument();
    expect(screen.getAllByRole("radio")).toHaveLength(4);
    view.rerender(sheet({ message: { ...message, text: "", photo: { id: "f1", width: 10, height: 10 } } }));
    expect(screen.getByText(t.photo)).toBeInTheDocument();
    view.rerender(sheet({ message: null }));
    expect(screen.queryByTestId("chat-report")).toBeNull();
    expect(document.querySelector("dialog")).not.toHaveAttribute("open");
  });

  it("needs a reason, then sends it once and reports back", async () => {
    let finish: (r: Result) => void = () => undefined;
    actions.reportChatMessageAction.mockImplementationOnce(() => new Promise<Result>((r) => (finish = r)));
    render(sheet());
    await submit();
    expect(screen.getByRole("alert")).toHaveTextContent(t.report.reasonNeeded);
    expect(actions.reportChatMessageAction).not.toHaveBeenCalled();
    pick("abusive");
    expect(screen.queryByRole("alert")).toBeNull();
    pick("spam");
    await submit();
    expect(screen.getByRole("button", { name: t.report.pending })).toBeDisabled();
    expect(screen.getByRole("button", { name: t.report.cancel })).toBeDisabled();
    expect(actions.reportChatMessageAction).toHaveBeenCalledExactlyOnceWith("b1", { messageId: "m1", reason: "spam" });
    await act(async () => finish({ ok: true }));
    expect(onReported).toHaveBeenCalledExactlyOnceWith("m1");
  });

  it("a message that is gone says so; other refusals use the shared words", async () => {
    actions.reportChatMessageAction.mockResolvedValueOnce({ ok: false, code: "NOT_FOUND" }).mockResolvedValueOnce({ ok: false, code: "UNAUTHENTICATED" }).mockRejectedValueOnce(new Error("offline"));
    render(sheet());
    pick("other");
    await submit();
    expect(screen.getByRole("alert")).toHaveTextContent(t.report.gone);
    await submit();
    expect(screen.getByRole("alert")).toHaveTextContent(en.errors.UNAUTHENTICATED);
    await submit();
    expect(screen.getByRole("alert")).toHaveTextContent(en.errors.generic);
    expect(onReported).not.toHaveBeenCalled();
  });

  it("Cancel and Close close it; the reason starts empty the next time", () => {
    const view = render(sheet());
    pick("spam");
    fireEvent.click(screen.getByRole("button", { name: t.report.cancel }));
    fireEvent.click(screen.getByRole("button", { name: t.report.close }));
    expect(onClose).toHaveBeenCalledTimes(2);
    view.rerender(sheet({ message: null }));
    view.rerender(sheet());
    for (const radio of screen.getAllByRole("radio")) expect(radio).not.toBeChecked();
  });
});

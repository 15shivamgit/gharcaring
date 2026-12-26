import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import en from "@/messages/en.json";
import type { StaffChatMessage } from "@/lib/chat/staff";
import { BookingChat } from "./booking-chat";

// P9-T13 (06 §19.5): the Chat card on the admin booking page — closed with numbers only, then every
// message with its marks; hide with a reason, show again, mark a report checked.

type Result = { ok: true; messages: StaffChatMessage[] } | { ok: false; code: string };
const actions = vi.hoisted(() => ({ openBookingChatAction: vi.fn(), hideChatMessageAction: vi.fn(), showChatMessageAction: vi.fn(), checkChatReportAction: vi.fn() }));
vi.mock("@/lib/actions/admin-chat", () => actions);

const t = en.admin.chat;
const words = { list: en.chat.list, today: en.chat.today, yesterday: en.chat.yesterday, reasons: en.chat.report.reasons };
const m = (id: string, side: StaffChatMessage["side"], text: string, more: Partial<StaffChatMessage> = {}): StaffChatMessage => ({
  id,
  side,
  name: side === "customer" ? "Sita Devi" : "Raju Kumar",
  text,
  sentAt: "2026-12-27T05:00:00.000Z",
  ...more,
});
const report = { at: "2026-12-27T06:00:00.000Z", reason: "pay_outside", checkedAt: null, checkedBy: null } as const;
const hidden = { at: "2026-12-27T07:00:00.000Z", by: "Asha", reason: "Asks for cash" };

const card = (props: Partial<Parameters<typeof BookingChat>[0]> = {}) =>
  render(<BookingChat bookingId="b1" summary={{ messages: 3, reported: 1 }} canModerate locale="en" t={t} words={words} te={en.errors} {...props} />);
const click = (name: string, within_: HTMLElement = document.body) => act(async () => void fireEvent.click(within(within_).getByRole("button", { name })));
const open = async (messages: StaffChatMessage[], props: Parameters<typeof card>[0] = {}) => {
  actions.openBookingChatAction.mockResolvedValueOnce({ ok: true, messages } satisfies Result);
  card(props);
  await click(t.open);
};
const row = (id: string) => document.querySelector<HTMLElement>(`[data-message="${id}"]`)!;

// jsdom has no layout and no modal dialogs; the browser behaviour itself is covered by Playwright.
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
  vi.resetAllMocks();
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-27T10:00:00Z") });
  vi.spyOn(HTMLElement.prototype, "offsetTop", "get").mockImplementation(function (this: HTMLElement) {
    return this.dataset.message ? Number(this.dataset.message.slice(1)) * 100 : 0;
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("BookingChat: closed", () => {
  it("shows numbers only and says that opening is recorded; nothing is fetched", () => {
    const view = card();
    const section = screen.getByRole("region", { name: t.title });
    expect(section).toHaveAttribute("id", "chat");
    expect(section).toHaveTextContent("3 messages");
    expect(screen.getByTestId("admin-chat-reports")).toHaveTextContent("1 reported");
    expect(screen.getByText(t.intro)).toBeInTheDocument();
    expect(screen.queryByTestId("admin-chat-messages")).toBeNull();
    expect(actions.openBookingChatAction).not.toHaveBeenCalled();
    view.unmount();
    card({ summary: { messages: 1, reported: 0 } });
    expect(screen.getByRole("region", { name: t.title })).toHaveTextContent("1 message");
    expect(screen.queryByTestId("admin-chat-reports")).toBeNull();
  });

  it("a refusal says why; it can be tried again", async () => {
    let finish: (r: Result) => void = () => undefined;
    actions.openBookingChatAction.mockImplementationOnce(() => new Promise<Result>((r) => (finish = r)));
    card();
    await click(t.open);
    expect(screen.getByRole("button", { name: t.loading })).toBeDisabled();
    await act(async () => finish({ ok: false, code: "FORBIDDEN" }));
    expect(screen.getByRole("alert")).toHaveTextContent(en.errors.FORBIDDEN);
    expect(screen.getByRole("button", { name: t.open })).toBeEnabled();
  });
});

describe("BookingChat: open", () => {
  it("every message with its side, name, day and time; photos open in a new tab", async () => {
    await open([
      m("m1", "customer", "Gate no. 2", { sentAt: "2026-12-26T05:00:00.000Z" }),
      m("m2", "technician", "", { photo: { id: "f1", width: 1200, height: 1600 } }),
      m("m3", "customer", "", { name: null, deleted: true }),
    ]);
    expect(actions.openBookingChatAction).toHaveBeenCalledWith("b1");
    expect(screen.getByText("Yesterday")).toBeInTheDocument();
    expect(screen.getByText("Today")).toBeInTheDocument();
    expect(row("m1")).toHaveTextContent("Sita Devi · Customer · 10:30 amGate no. 2");
    expect(row("m2")).toHaveTextContent("Raju Kumar · Technician · 10:30 am");
    const link = screen.getByRole("link", { name: "Open the photo from Raju Kumar in a new tab" });
    expect(link).toHaveAttribute("href", "/api/files/f1");
    expect(link).toHaveAttribute("target", "_blank");
    // An erased account: nothing left to hide.
    expect(row("m3")).toHaveTextContent(`Customer · Customer · 10:30 am${t.deleted}`);
    expect(within(row("m3")).queryByRole("button")).toBeNull();
    expect(screen.queryByText(t.intro)).toBeNull();
    expect(screen.queryByTestId("admin-chat-reports")).toBeNull();
    // Opens at the newest, with the keyboard in the list.
    const list = screen.getByRole("group", { name: en.chat.list });
    expect(list).toHaveFocus();
    expect(list.scrollTop).toBe(288);
  });

  it("opens at the first open report; Load again counts afresh and jumps again", async () => {
    await open([m("m1", "customer", "Hi"), m("m2", "technician", "Pay me directly", { report }), m("m3", "customer", "No")]);
    const list = screen.getByRole("group", { name: en.chat.list });
    expect(list.scrollTop).toBe(188);
    expect(row("m2")).toHaveTextContent("Reported: Wants to pay or work outside GharCare · 27 Dec 2026, 11:30 am");
    list.scrollTop = 0;
    actions.openBookingChatAction.mockResolvedValueOnce({ ok: true, messages: [m("m1", "customer", "Hi"), m("m2", "technician", "Pay me directly", { report }), m("m4", "customer", "Bad", { report })] });
    await click(t.reload);
    expect(list.scrollTop).toBe(188);
    expect(screen.getByTestId("admin-chat-reports")).toHaveTextContent("2 reported");
    // Deleted meanwhile (the 180 days are over): an empty list, no jump.
    actions.openBookingChatAction.mockResolvedValueOnce({ ok: true, messages: [] });
    await click(t.reload);
    expect(screen.getByRole("region", { name: t.title })).toHaveTextContent("0 messages");
  });

  it("finance reads the marks but gets no buttons", async () => {
    await open([m("m1", "technician", "Pay me directly", { report }), m("m2", "customer", "Rude", { hidden: { ...hidden, by: null }, report: { ...report, checkedAt: "2026-12-27T07:00:00.000Z" } })], { canModerate: false });
    expect(row("m2")).toHaveTextContent("Checked by — · 27 Dec 2026, 12:30 pm");
    expect(row("m2")).toHaveTextContent("Hidden from both sides by — · 27 Dec 2026, 12:30 pmReason: Asks for cash");
    for (const id of ["m1", "m2"]) expect(within(row(id)).queryByRole("button")).toBeNull();
  });
});

describe("BookingChat: moderating", () => {
  it("Hide needs a reason of 5 characters; the message is marked, and the open report goes with it", async () => {
    await open([m("m1", "technician", "Pay me directly", { report })]);
    await click(t.hide, row("m1"));
    const dialog = screen.getByRole("dialog", { name: t.hideTitle });
    expect(dialog).toHaveTextContent(t.hideBody);
    const reason = within(dialog).getByRole("textbox", { name: t.reasonLabel });
    expect(reason).toHaveAttribute("maxlength", "200");
    fireEvent.change(reason, { target: { value: "cash" } });
    await click(t.hideConfirm);
    expect(within(dialog).getByRole("alert")).toHaveTextContent(t.reasonNeeded);
    expect(actions.hideChatMessageAction).not.toHaveBeenCalled();

    // A refusal shows in the dialog only.
    actions.hideChatMessageAction.mockResolvedValueOnce({ ok: false, code: "NOT_FOUND" });
    fireEvent.change(reason, { target: { value: " Asks for cash " } });
    await click(t.hideConfirm);
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(within(dialog).getByRole("alert")).toHaveTextContent(en.errors.NOT_FOUND);

    actions.hideChatMessageAction.mockResolvedValueOnce({ ok: true, messages: [m("m1", "technician", "Pay me directly", { hidden, report: { ...report, checkedAt: hidden.at, checkedBy: "Asha" } })] });
    await click(t.hideConfirm);
    expect(actions.hideChatMessageAction).toHaveBeenLastCalledWith("b1", "m1", "Asks for cash");
    expect(dialog).not.toHaveAttribute("open");
    expect(screen.getByRole("status")).toHaveTextContent(t.done.hide);
    expect(row("m1")).toHaveTextContent("Hidden from both sides by Asha · 27 Dec 2026, 12:30 pmReason: Asks for cash");
    expect(screen.queryByTestId("admin-chat-reports")).toBeNull();
    expect(within(row("m1")).queryByRole("button", { name: t.check })).toBeNull();
  });

  it("the dialog can be left; an earlier message is cleared", async () => {
    await open([m("m1", "technician", "Hi"), m("m2", "technician", "Bye", { hidden })]);
    actions.showChatMessageAction.mockResolvedValueOnce({ ok: false, code: "SOMETHING_NEW" });
    await click(t.show, row("m2"));
    expect(screen.getByRole("alert")).toHaveTextContent(en.errors.generic);
    await click(t.hide, row("m1"));
    expect(screen.queryByRole("alert")).toBeNull();
    await click(t.keep);
    expect(document.querySelector("dialog")).not.toHaveAttribute("open");
    expect(actions.hideChatMessageAction).not.toHaveBeenCalled();
  });

  it("Show again puts it back without asking; Mark checked closes the report and keeps the keyboard in the list", async () => {
    await open([m("m1", "technician", "Hi", { hidden }), m("m2", "customer", "Hey", { report })]);
    actions.showChatMessageAction.mockResolvedValueOnce({ ok: true, messages: [m("m1", "technician", "Hi"), m("m2", "customer", "Hey", { report })] });
    await click(t.show, row("m1"));
    expect(actions.showChatMessageAction).toHaveBeenCalledWith("b1", "m1");
    expect(screen.getByRole("status")).toHaveTextContent(t.done.show);
    expect(within(row("m1")).getByRole("button", { name: t.hide })).toBeInTheDocument();

    const list = screen.getByRole("group", { name: en.chat.list });
    list.scrollTop = 0;
    actions.checkChatReportAction.mockResolvedValueOnce({ ok: true, messages: [m("m1", "technician", "Hi"), m("m2", "customer", "Hey", { report: { ...report, checkedAt: hidden.at, checkedBy: "Asha" } })] });
    await click(t.check, row("m2"));
    expect(actions.checkChatReportAction).toHaveBeenCalledWith("b1", "m2");
    expect(row("m2")).toHaveTextContent("Checked by Asha · 27 Dec 2026, 12:30 pm");
    expect(screen.getByRole("status")).toHaveTextContent(t.done.check);
    expect(list).toHaveFocus();
    // No jump: staff stay where they were reading.
    expect(list.scrollTop).toBe(0);
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import en from "@/messages/en.json";
import hi from "@/messages/hi.json";
import { BlockedSection } from "./blocked-section";

// P9-T14 (06 §19.6): the profile's "Blocked in chat" — who, since when, from which booking, Unblock.

type Result = { ok: true } | { ok: false; code: string };
const actions = vi.hoisted(() => ({ removeChatBlockAction: vi.fn() }));
vi.mock("@/lib/actions/chat", () => actions);

const t = en.chat;
const raju = { id: "k1", name: "Raju", bookingCode: "GC2612-00041", at: new Date("2026-12-26T20:00:00Z") }; // 27 Dec in India
const nameless = { id: "k2", name: null, bookingCode: null, at: new Date("2026-12-01T06:00:00Z") };
const section = (blocks: (typeof raju | typeof nameless)[], props: Partial<Parameters<typeof BlockedSection>[0]> = {}) => (
  <BlockedSection blocks={blocks} audience="customer" locale="en" t={en} {...props} />
);
const unblock = (name: string) => act(async () => void fireEvent.click(screen.getByRole("button", { name: `Unblock ${name}` })));

beforeEach(() => vi.resetAllMocks());

describe("BlockedSection", () => {
  it("nobody blocked: nothing at all", () => {
    const { container } = render(section([]));
    expect(container).toBeEmptyDOMElement();
  });

  it("a customer's list: first name or Technician, the India date, the booking when there is one", () => {
    render(section([raju, nameless]));
    expect(screen.getByRole("region", { name: t.blockedList.title })).toHaveTextContent(t.blockedList.introCustomer);
    expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual(["RajuBlocked on 27 Dec 2026 · booking GC2612-00041Unblock", "TechnicianBlocked on 1 Dec 2026Unblock"]);
  });

  it("a technician's list speaks of customers, in Hindi too", () => {
    render(section([nameless], { audience: "technician", locale: "hi", t: hi }));
    expect(screen.getByText(hi.chat.blockedList.introTechnician)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "ग्राहक को अनब्लॉक करें" })).toBeInTheDocument();
  });

  it("Unblock: one at a time, then says so with the keyboard on the heading, also once the list is empty", async () => {
    let finish: (r: Result) => void = () => undefined;
    actions.removeChatBlockAction.mockImplementationOnce(() => new Promise<Result>((r) => (finish = r)));
    const view = render(section([raju, nameless]));
    await unblock("Raju");
    expect(actions.removeChatBlockAction).toHaveBeenCalledExactlyOnceWith("k1");
    expect(screen.getByRole("button", { name: t.block.unblocking })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Unblock Technician" })).toBeDisabled();
    await act(async () => finish({ ok: true }));
    // The action refreshed the page: the row is gone.
    view.rerender(section([nameless]));
    expect(screen.getByRole("status")).toHaveTextContent("Raju is unblocked.");
    expect(screen.getByRole("heading", { name: t.blockedList.title })).toHaveFocus();

    actions.removeChatBlockAction.mockResolvedValueOnce({ ok: true });
    await unblock("Technician");
    view.rerender(section([]));
    expect(screen.getByRole("status")).toHaveTextContent("Technician is unblocked.");
    expect(screen.queryByRole("list")).toBeNull();
    expect(screen.queryByText(t.blockedList.introCustomer)).toBeNull();
  });

  it("a failure says why and keeps the row", async () => {
    actions.removeChatBlockAction.mockResolvedValueOnce({ ok: false, code: "UNAUTHENTICATED" }).mockRejectedValueOnce(new Error("offline"));
    render(section([raju]));
    await unblock("Raju");
    expect(screen.getByRole("alert")).toHaveTextContent(en.errors.UNAUTHENTICATED);
    await unblock("Raju");
    expect(screen.getByRole("alert")).toHaveTextContent(en.errors.generic);
    expect(screen.getByRole("button", { name: "Unblock Raju" })).toBeEnabled();
  });

  it("the page left before the answer: nothing breaks", async () => {
    let finish: (r: Result) => void = () => undefined;
    actions.removeChatBlockAction.mockImplementationOnce(() => new Promise<Result>((r) => (finish = r)));
    const view = render(section([raju]));
    await unblock("Raju");
    view.unmount();
    await act(async () => finish({ ok: true }));
    expect(document.body).toHaveFocus();
  });
});

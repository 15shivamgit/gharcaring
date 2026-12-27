import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import en from "@/messages/en.json";
import { ChatButton } from "./chat-button";

// P9-T11 (06 §19.2): "Chat with Raju" with its unread badge, opening the chat panel.

vi.mock("./chat-thread", () => ({
  ChatThread: ({ onRead, peer }: { onRead?: () => void; peer: { name: string } | null }) => (
    <>
      <button type="button" onClick={onRead}>
        thread
      </button>
      <p data-testid="peer">{peer?.name}</p>
      <dialog data-testid="inner" />
    </>
  ),
}));

const t = en.chat;
let status = 200;
let unread = 3;
const fetchMock = vi.fn(async (_url: string) => new Response(JSON.stringify({ open: true, unread }), { status }));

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

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  status = 200;
  unread = 3;
  fetchMock.mockClear();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const button = (props: Partial<Parameters<typeof ChatButton>[0]> = {}) =>
  render(<ChatButton bookingId="b1" title="Chat with Raju" label="Chat with Raju" unread={0} audience="customer" peer={{ name: "Raju", assignedAt: 1 }} locale="en" t={t} te={en.errors} {...props} />);
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

describe("ChatButton", () => {
  it("shows the unread badge (read out as a count) and opens the panel; Close and the backdrop close it", async () => {
    button({ unread: 2 });
    const open = screen.getByTestId("chat-button");
    expect(open).toHaveAccessibleName("Chat with Raju, 2 unread");
    expect(screen.getByTestId("chat-panel")).not.toHaveAttribute("open");
    fireEvent.click(open);
    expect(screen.getByTestId("chat-panel")).toHaveAttribute("open");
    expect(screen.getByRole("heading", { name: "Chat with Raju" })).toBeInTheDocument();
    expect(screen.getByTestId("peer")).toHaveTextContent("Raju");
    // Reading the chat clears the badge.
    fireEvent.click(screen.getByRole("button", { name: "thread" }));
    expect(screen.queryByTestId("chat-unread")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: t.close }));
    expect(screen.getByTestId("chat-panel")).not.toHaveAttribute("open");
    expect(screen.queryByRole("button", { name: "thread" })).toBeNull();

    fireEvent.click(open);
    // A click inside the panel stays; one on the backdrop (the dialog itself) closes it.
    fireEvent.click(screen.getByRole("heading", { name: "Chat with Raju" }));
    expect(screen.getByTestId("chat-panel")).toHaveAttribute("open");
    fireEvent.click(screen.getByTestId("chat-panel"));
    expect(screen.getByTestId("chat-panel")).not.toHaveAttribute("open");
  });

  it("a dialog closing inside the chat (the photo viewer, the report and block sheets) leaves the panel open; Esc on the panel closes it", () => {
    button({ startOpen: true });
    const panel = screen.getByTestId("chat-panel") as HTMLDialogElement;
    // React hands `close` on to the panel's handler; the browser doesn't bubble it.
    fireEvent(screen.getByTestId("inner"), new Event("close"));
    expect(panel).toHaveAttribute("open");
    expect(screen.getByRole("button", { name: "thread" })).toBeInTheDocument();
    act(() => panel.close());
    expect(screen.queryByRole("button", { name: "thread" })).toBeNull();
  });

  it("no badge at 0; `startOpen` (?chat=1) opens it with the page", () => {
    button({ startOpen: true });
    expect(screen.queryByTestId("chat-unread")).toBeNull();
    expect(screen.getByTestId("chat-panel")).toHaveAttribute("open");
  });

  it("polls the badge every 15 s while closed, not while open; 404 stops it, other failures are skipped", async () => {
    button();
    await wait(14_999);
    expect(fetchMock).not.toHaveBeenCalled();
    await wait(1);
    expect(fetchMock).toHaveBeenCalledWith("/api/bookings/b1/chat?unread=1", expect.objectContaining({ cache: "no-store" }));
    expect(screen.getByTestId("chat-unread")).toHaveTextContent("3");

    fireEvent.click(screen.getByTestId("chat-button"));
    await wait(60_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: t.close }));

    status = 500;
    unread = 9;
    await wait(15_000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId("chat-unread")).toHaveTextContent("3");
    status = 404;
    await wait(15_000);
    await wait(60_000);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import en from "@/messages/en.json";
import type { ChatMessage } from "@/lib/chat/thread";
import { ChatThread } from "./chat-thread";

// P9-T11 (06 §19.2): the chat panel — polled bubbles under day lines, sending with retry, Enter rules.

type Result = { ok: true; message: ChatMessage } | { ok: false; code: string };
const actions = vi.hoisted(() => ({ sendChatMessageAction: vi.fn(async (..._args: unknown[]): Promise<Result> => ({ ok: false, code: "VALIDATION" })) }));
vi.mock("@/lib/actions/chat", () => actions);

const t = en.chat;
const NOW = new Date("2026-12-26T10:00:00Z"); // 3:30 pm IST
const msg = (id: string, from: ChatMessage["from"], text = id, sentAt = "2026-12-26T09:00:00.000Z", clientId?: string): ChatMessage => ({
  id,
  from,
  text,
  sentAt,
  ...(clientId ? { clientId } : {}),
});

type Answer = { status?: number; body?: { open: boolean; messages: ChatMessage[]; readUpTo: string | null }; error?: boolean };
let answers: Answer[] = [];
const fetchMock = vi.fn(async (_url: string) => {
  const a = answers.length > 1 ? answers.shift()! : (answers[0] ?? { body: { open: true, messages: [], readUpTo: null } });
  if (a.error) throw new Error("offline");
  return new Response(JSON.stringify(a.body ?? {}), { status: a.status ?? 200 });
});
let finePointer = true;

const flush = () => act(() => vi.advanceTimersByTimeAsync(0));
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const box = () => screen.getByRole("textbox", { name: t.label });
const thread = (props: Partial<Parameters<typeof ChatThread>[0]> = {}) =>
  render(<ChatThread bookingId="b1" audience="customer" locale="en" t={t} te={en.errors} {...props} />);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  vi.setSystemTime(NOW);
  answers = [];
  fetchMock.mockClear();
  actions.sendChatMessageAction.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  finePointer = true;
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: q === "(pointer: fine)" && finePointer }));
  let n = 0;
  vi.spyOn(crypto, "randomUUID").mockImplementation(() => `00000000-0000-4000-8000-00000000000${++n}` as `${string}-${string}-${string}-${string}-${string}`);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("ChatThread: reading", () => {
  it("loads the chat: bubbles under day lines with who sent them and the IST time; tells the panel it read them", async () => {
    answers = [{ body: { open: true, readUpTo: null, messages: [msg("a", "technician", "Gate open?", "2026-12-25T09:00:00.000Z"), msg("b", "me", "Yes, gate 2")] } }];
    const onRead = vi.fn();
    thread({ onRead });
    await flush();
    expect(fetchMock).toHaveBeenCalledWith("/api/bookings/b1/chat", expect.objectContaining({ cache: "no-store" }));
    expect(screen.getByText("Yesterday")).toBeInTheDocument();
    expect(screen.getByText("Today")).toBeInTheDocument();
    expect(screen.getByTestId("chat-theirs")).toHaveTextContent("Technician: Gate open?2:30 pm");
    expect(screen.getByTestId("chat-mine")).toHaveTextContent("You: Yes, gate 2");
    expect(onRead).toHaveBeenCalled();
    // Nothing new to announce on the first load, and no "New" line without an earlier read mark.
    expect(screen.queryByText(t.newLine)).toBeNull();
  });

  it("an empty chat says what it is for (customer / technician)", async () => {
    const view = thread();
    await flush();
    expect(screen.getByText(t.empty)).toBeInTheDocument();
    view.unmount();
    thread({ audience: "technician" });
    await flush();
    expect(screen.getByText(t.emptyTechnician)).toBeInTheDocument();
  });

  it("a New line above the first unread message after an earlier read", async () => {
    answers = [{ body: { open: true, readUpTo: "a", messages: [msg("a", "customer"), msg("b", "me"), msg("c", "customer", "Hello?")] } }];
    thread({ audience: "technician" });
    await flush();
    expect(screen.getByText(t.newLine)).toBeInTheDocument();
    expect(screen.getAllByTestId("chat-theirs")[0]).toHaveTextContent("Customer: a");
  });

  it("polls every 4 s after the last id, announces the other side's new message, and slows to 15 s after a quiet minute", async () => {
    answers = [{ body: { open: true, readUpTo: null, messages: [msg("a", "me")] } }, { body: { open: true, readUpTo: "a", messages: [msg("b", "technician", "On my way")] } }, { body: { open: true, readUpTo: "b", messages: [] } }];
    thread();
    await flush();
    await wait(4000);
    expect(fetchMock).toHaveBeenLastCalledWith("/api/bookings/b1/chat?after=a", expect.anything());
    expect(screen.getByText("New message: On my way")).toBeInTheDocument();
    await wait(4000);
    expect(fetchMock).toHaveBeenLastCalledWith("/api/bookings/b1/chat?after=b", expect.anything());
    const calls = fetchMock.mock.calls.length;
    await wait(60_000);
    // 4 s polls until the minute is up, then 15 s.
    const during = fetchMock.mock.calls.length;
    expect(during - calls).toBeGreaterThanOrEqual(12);
    await wait(15_000);
    expect(fetchMock.mock.calls.length - during).toBe(1);
  });

  it("a failed load says so and tries again; 401 / 404 stops polling", async () => {
    answers = [{ error: true }, { status: 500 }, { body: { open: true, readUpTo: null, messages: [] } }, { status: 404 }];
    thread();
    await flush();
    expect(screen.getByText(t.loadFailed)).toBeInTheDocument();
    await wait(4000);
    expect(screen.getByText(t.loadFailed)).toBeInTheDocument();
    await wait(4000);
    expect(screen.queryByText(t.loadFailed)).toBeNull();
    await wait(4000);
    const calls = fetchMock.mock.calls.length;
    await wait(60_000);
    expect(fetchMock.mock.calls.length).toBe(calls);
  });

  it("a closed chat shows the closed line instead of the box", async () => {
    answers = [{ body: { open: false, readUpTo: null, messages: [msg("a", "technician")] } }];
    const view = thread();
    await flush();
    expect(screen.getByTestId("chat-closed")).toHaveTextContent(t.closedCustomer);
    expect(screen.queryByRole("textbox")).toBeNull();
    view.unmount();
    thread({ audience: "technician" });
    await flush();
    expect(screen.getByTestId("chat-closed")).toHaveTextContent(t.closedTechnician);
  });
});

describe("ChatThread: sending", () => {
  it("the box waits for the first load; Send shows the bubble at once, then the stored one with its time", async () => {
    let finish: (r: Result) => void = () => undefined;
    actions.sendChatMessageAction.mockImplementationOnce(() => new Promise<Result>((r) => (finish = r)));
    thread();
    expect(box()).toBeDisabled();
    await flush();
    const send = screen.getByRole("button", { name: t.send });
    expect(send).toBeDisabled();
    fireEvent.change(box(), { target: { value: "  Bring the remote  " } });
    fireEvent.click(send);
    expect(box()).toHaveValue("");
    expect(screen.getByTestId("chat-mine")).toHaveTextContent(`Bring the remote${t.sending}`);
    expect(actions.sendChatMessageAction).toHaveBeenCalledWith("b1", { text: "Bring the remote", clientId: "00000000-0000-4000-8000-000000000001" });
    await act(async () => finish({ ok: true, message: msg("z", "me", "Bring the remote", "2026-12-26T10:00:00.000Z", "00000000-0000-4000-8000-000000000001") }));
    expect(screen.getAllByTestId("chat-mine")).toHaveLength(1);
    expect(screen.getByTestId("chat-mine")).toHaveTextContent("Bring the remote3:30 pm");
  });

  it("a refused send shows why and is retried with the same client id", async () => {
    actions.sendChatMessageAction
      .mockResolvedValueOnce({ ok: false, code: "RATE_LIMITED" })
      .mockResolvedValueOnce({ ok: false, code: "VALIDATION" })
      .mockResolvedValueOnce({ ok: false, code: "SOMETHING_NEW" })
      .mockRejectedValueOnce(new Error("offline"));
    thread();
    await flush();
    fireEvent.change(box(), { target: { value: "Hello" } });
    await act(async () => void fireEvent.submit(box().closest("form")!));
    expect(screen.getByRole("alert")).toHaveTextContent(t.errors.RATE_LIMITED);
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: t.failed })));
    // Not a chat refusal: the shared text.
    expect(screen.getByRole("alert")).toHaveTextContent(en.errors.VALIDATION);
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: t.failed })));
    // An unknown code: the generic text.
    expect(screen.getByRole("alert")).toHaveTextContent(en.errors.generic);
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: t.failed })));
    // Thrown (offline): failed again, no reason to show.
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("button", { name: t.failed })).toBeInTheDocument();
    actions.sendChatMessageAction.mockResolvedValueOnce({ ok: true, message: msg("z", "me", "Hello", NOW.toISOString(), "00000000-0000-4000-8000-000000000001") });
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: t.failed })));
    for (const call of actions.sendChatMessageAction.mock.calls) expect(call[1]).toEqual({ text: "Hello", clientId: "00000000-0000-4000-8000-000000000001" });
    expect(screen.queryByRole("button", { name: t.failed })).toBeNull();
  });

  it("CHAT_CLOSED closes the box", async () => {
    actions.sendChatMessageAction.mockResolvedValueOnce({ ok: false, code: "CHAT_CLOSED" });
    thread();
    await flush();
    fireEvent.change(box(), { target: { value: "Late" } });
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: t.send })));
    expect(screen.getByTestId("chat-closed")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("blank text isn't sent; the counter shows from 900 characters", async () => {
    thread();
    await flush();
    fireEvent.change(box(), { target: { value: "   " } });
    fireEvent.submit(box().closest("form")!);
    expect(actions.sendChatMessageAction).not.toHaveBeenCalled();
    expect(screen.queryByText(/\/1000$/)).toBeNull();
    fireEvent.change(box(), { target: { value: "x".repeat(900) } });
    expect(screen.getByText("900/1000")).toBeInTheDocument();
  });

  it("Enter sends on a desktop (fine pointer); Shift+Enter, typing in an IME and phones get a new line", async () => {
    actions.sendChatMessageAction.mockResolvedValue({ ok: false, code: "VALIDATION" });
    thread();
    await flush();
    fireEvent.change(box(), { target: { value: "Hi" } });
    fireEvent.keyDown(box(), { key: "a" });
    fireEvent.keyDown(box(), { key: "Enter", shiftKey: true });
    fireEvent.keyDown(box(), { key: "Enter", isComposing: true });
    finePointer = false;
    fireEvent.keyDown(box(), { key: "Enter" });
    const matchMedia = window.matchMedia;
    vi.stubGlobal("matchMedia", undefined);
    fireEvent.keyDown(box(), { key: "Enter" });
    expect(actions.sendChatMessageAction).not.toHaveBeenCalled();
    vi.stubGlobal("matchMedia", matchMedia);
    finePointer = true;
    await act(async () => void fireEvent.keyDown(box(), { key: "Enter" }));
    expect(actions.sendChatMessageAction).toHaveBeenCalledTimes(1);
  });
});

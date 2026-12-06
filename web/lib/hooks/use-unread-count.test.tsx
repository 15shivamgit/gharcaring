import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { UNREAD_POLL_MS, useUnreadCount } from "./use-unread-count";

// P6-T04: the Alerts badge's unread count — polled while visible (03 §5).

const client = vi.hoisted(() => ({
  fetchUnread: vi.fn(async (): Promise<number | "gone" | null> => 0),
  UNREAD_EVENT: "gharcare:unread",
}));
vi.mock("@/lib/notifications/client", () => client);

let visibility: DocumentVisibilityState = "visible";
function setVisibility(next: DocumentVisibilityState) {
  visibility = next;
  document.dispatchEvent(new Event("visibilitychange"));
}
const flush = () => act(async () => undefined);
const announce = (detail: unknown) => act(() => void window.dispatchEvent(new CustomEvent("gharcare:unread", { detail })));
const advance = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

beforeEach(() => {
  vi.useFakeTimers();
  visibility = "visible";
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility);
  client.fetchUnread.mockReset().mockResolvedValue(0);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("useUnreadCount", () => {
  it("asks at once, then every 60 s while visible", async () => {
    client.fetchUnread.mockResolvedValueOnce(2).mockResolvedValueOnce(5);
    const { result } = renderHook(() => useUnreadCount(true));
    expect(result.current).toBeNull();
    await flush();
    expect(result.current).toBe(2);
    await advance(UNREAD_POLL_MS - 1);
    expect(client.fetchUnread).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(result.current).toBe(5);
    expect(client.fetchUnread).toHaveBeenCalledTimes(2);
  });

  it("pauses while hidden and asks at once on return; a hidden start waits for the return", async () => {
    visibility = "hidden";
    const { result } = renderHook(() => useUnreadCount(true));
    await advance(UNREAD_POLL_MS * 3);
    expect(client.fetchUnread).not.toHaveBeenCalled();

    client.fetchUnread.mockResolvedValueOnce(4);
    await act(async () => setVisibility("visible"));
    expect(result.current).toBe(4);

    await act(async () => setVisibility("hidden"));
    await advance(UNREAD_POLL_MS * 2);
    expect(client.fetchUnread).toHaveBeenCalledTimes(1);
  });

  it("hidden while a request is out, or when a count is announced: no timer until it's back", async () => {
    let answer: (n: number) => void = () => undefined;
    client.fetchUnread.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    const { result } = renderHook(() => useUnreadCount(true));
    await act(async () => setVisibility("hidden"));
    await act(async () => answer(2));
    expect(result.current).toBe(2);
    announce(1);
    expect(result.current).toBe(1);
    await advance(UNREAD_POLL_MS * 3);
    expect(client.fetchUnread).toHaveBeenCalledTimes(1);
  });

  it("a trouble answer keeps the last count and tries again next round", async () => {
    client.fetchUnread.mockResolvedValueOnce(3).mockResolvedValueOnce(null).mockResolvedValueOnce(1);
    const { result } = renderHook(() => useUnreadCount(true));
    await flush();
    await advance(UNREAD_POLL_MS);
    expect(result.current).toBe(3);
    await advance(UNREAD_POLL_MS);
    expect(result.current).toBe(1);
  });

  it("signed out: no badge, and no more asking", async () => {
    client.fetchUnread.mockResolvedValueOnce(3).mockResolvedValueOnce("gone");
    const { result } = renderHook(() => useUnreadCount(true));
    await flush();
    await advance(UNREAD_POLL_MS);
    expect(result.current).toBeNull();
    await advance(UNREAD_POLL_MS * 3);
    await act(async () => setVisibility("visible"));
    announce(2);
    expect(result.current).toBeNull();
    await advance(UNREAD_POLL_MS * 2);
    expect(client.fetchUnread).toHaveBeenCalledTimes(2);
  });

  it("an announced count shows at once and restarts the wait", async () => {
    client.fetchUnread.mockResolvedValue(6);
    const { result } = renderHook(() => useUnreadCount(true));
    await flush();
    await advance(UNREAD_POLL_MS / 2);
    announce(0);
    expect(result.current).toBe(0);
    await advance(UNREAD_POLL_MS - 1);
    expect(client.fetchUnread).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(client.fetchUnread).toHaveBeenCalledTimes(2);
    announce("x"); // not a count: ignored
    expect(result.current).toBe(6);
  });

  it("one request at a time: a return while one is out doesn't send another", async () => {
    let answer: (n: number) => void = () => undefined;
    client.fetchUnread.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    const { result } = renderHook(() => useUnreadCount(true));
    await act(async () => setVisibility("visible"));
    announce(9); // while the first is out: taken, but no new timer yet
    expect(client.fetchUnread).toHaveBeenCalledTimes(1);
    await act(async () => answer(1));
    expect(result.current).toBe(1);
    await advance(UNREAD_POLL_MS);
    expect(client.fetchUnread).toHaveBeenCalledTimes(2);
  });

  it("unmounted mid-request: the late answer is dropped; listeners go", async () => {
    let answer: (n: number) => void = () => undefined;
    client.fetchUnread.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    const { result, unmount } = renderHook(() => useUnreadCount(true));
    unmount();
    await act(async () => answer(5));
    expect(result.current).toBeNull();
    await act(async () => setVisibility("visible"));
    await advance(UNREAD_POLL_MS * 2);
    expect(client.fetchUnread).toHaveBeenCalledTimes(1);
  });

  it("disabled: never asks", async () => {
    const { result } = renderHook(() => useUnreadCount(false));
    await advance(UNREAD_POLL_MS * 2);
    announce(3);
    expect(result.current).toBeNull();
    expect(client.fetchUnread).not.toHaveBeenCalled();
  });
});

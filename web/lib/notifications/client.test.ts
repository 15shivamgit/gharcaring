import { afterEach, describe, expect, it, vi } from "vitest";
import { READ_URL, UNREAD_EVENT, UNREAD_URL, announceUnread, fetchUnread, markNotificationsRead } from "./client";

// P6-T04: the browser side of the notification centre (03 §5).

const reply = (status: number, body?: unknown) =>
  vi.fn(async (..._args: unknown[]) => new Response(body === undefined ? "nope" : JSON.stringify(body), { status }));

function heard() {
  const counts: unknown[] = [];
  const listener = (event: Event) => counts.push((event as CustomEvent).detail);
  window.addEventListener(UNREAD_EVENT, listener);
  return { counts, stop: () => window.removeEventListener(UNREAD_EVENT, listener) };
}

afterEach(() => vi.unstubAllGlobals());

describe("fetchUnread", () => {
  it("the count, never cached", async () => {
    const fetchMock = reply(200, { unread: 3 });
    vi.stubGlobal("fetch", fetchMock);
    expect(await fetchUnread()).toBe(3);
    expect(fetchMock).toHaveBeenCalledWith(UNREAD_URL, expect.objectContaining({ cache: "no-store" }));
  });

  it.each([
    ["signed out", reply(401, { error: "UNAUTHENTICATED" }), "gone"],
    ["rate limited", reply(429, { error: "RATE_LIMITED" }), null],
    ["a server error", reply(500), null],
    ["a strange answer", reply(200, { unread: "3" }), null],
    ["a negative count", reply(200, { unread: -1 }), null],
    ["no body", reply(200, null), null],
    ["offline", vi.fn(async () => Promise.reject(new TypeError("Failed to fetch"))), null],
  ])("%s → %s", async (_name, fetchMock, expected) => {
    vi.stubGlobal("fetch", fetchMock);
    expect(await fetchUnread()).toBe(expected);
  });

  it("closes the body of a refused answer, even an empty one or one that can't be closed", async () => {
    const cancel = vi.fn(async () => {});
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 401, body: { cancel } })));
    expect(await fetchUnread()).toBe("gone");
    expect(cancel).toHaveBeenCalled();

    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 401 })));
    expect(await fetchUnread()).toBe("gone");

    const failing = vi.fn(() => Promise.reject(new Error("already closed")));
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 500, body: { cancel: failing } })));
    expect(await fetchUnread()).toBeNull();
    await Promise.resolve();
    expect(failing).toHaveBeenCalled();
  });
});

describe("markNotificationsRead", () => {
  it("some: posts the ids, announces and returns the new count", async () => {
    const fetchMock = reply(200, { unread: 1 });
    vi.stubGlobal("fetch", fetchMock);
    const events = heard();
    expect(await markNotificationsRead(["n1"])).toBe(1);
    events.stop();
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(READ_URL);
    expect(init).toMatchObject({ method: "POST", keepalive: true });
    expect(JSON.parse(init.body as string)).toEqual({ ids: ["n1"] });
    expect(events.counts).toEqual([1]);
  });

  it("all: an empty body", async () => {
    const fetchMock = reply(200, { unread: 0 });
    vi.stubGlobal("fetch", fetchMock);
    expect(await markNotificationsRead()).toBe(0);
    expect(JSON.parse((fetchMock.mock.calls[0] as [string, RequestInit])[1].body as string)).toEqual({});
  });

  it.each([
    ["refused", reply(400, { error: "VALIDATION" })],
    ["a strange answer", reply(200, { ok: true })],
    ["offline", vi.fn(async () => Promise.reject(new TypeError("Failed to fetch")))],
  ])("%s: null, and nothing announced", async (_name, fetchMock) => {
    vi.stubGlobal("fetch", fetchMock);
    const events = heard();
    expect(await markNotificationsRead(["n1"])).toBeNull();
    events.stop();
    expect(events.counts).toEqual([]);
  });
});

it("announceUnread: a window event with the count", () => {
  const events = heard();
  announceUnread(7);
  events.stop();
  expect(events.counts).toEqual([7]);
});

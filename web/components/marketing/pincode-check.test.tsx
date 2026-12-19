import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import en from "@/messages/en.json";
import hi from "@/messages/hi.json";
import { PincodeCheck } from "./pincode-check";

// P4-T05 (08 widget): "Do we serve your area?" — the PIN check and its Notify me.

vi.mock("@/lib/actions/leads", () => ({ submitLeadAction: vi.fn(async () => ({ ok: true })) }));

const fetchMock = vi.fn();
const reply = (status: number, body: unknown = {}) => Promise.resolve(new Response(JSON.stringify(body), { status }));
const type = (value: string) => fireEvent.change(screen.getByLabelText(en.pincode.label), { target: { value } });
const check = () => act(async () => void fireEvent.click(screen.getByRole("button", { name: en.pincode.check })));

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe("PincodeCheck", () => {
  it("a served PIN: says the city and links to booking", async () => {
    fetchMock.mockReturnValueOnce(reply(200, { served: true, city: "Begusarai" }));
    render(<PincodeCheck bookHref="/en/app/book/ac-repair" locale="en" t={en.pincode} tl={en.leads} />);
    type("851 1a01");
    expect(screen.getByLabelText(en.pincode.label)).toHaveValue("851 101");
    await check();
    expect(fetchMock).toHaveBeenCalledWith("/api/serviceability?pincode=851101");
    expect(screen.getByTestId("pincode-served")).toHaveTextContent("Yes! We serve Begusarai (851101).");
    expect(screen.getByRole("link", { name: en.pincode.book })).toHaveAttribute("href", "/en/app/book/ac-repair");
  });

  it("in Hindi the city has its Hindi name; an unknown stored name is shown as it is", async () => {
    fetchMock.mockReturnValueOnce(reply(200, { served: true, city: "Begusarai" })).mockReturnValueOnce(reply(200, { served: true, city: "Barauni" }));
    render(<PincodeCheck bookHref="/hi#services" locale="hi" t={hi.pincode} tl={hi.leads} />);
    fireEvent.change(screen.getByLabelText(hi.pincode.label), { target: { value: "851101" } });
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: hi.pincode.check })));
    expect(screen.getByTestId("pincode-served")).toHaveTextContent("बेगूसराय");
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: hi.pincode.check })));
    expect(screen.getByTestId("pincode-served")).toHaveTextContent("Barauni");
  });

  it("not served: Notify me opens the lead form with the PIN", async () => {
    fetchMock.mockReturnValueOnce(reply(200, { served: false, city: null }));
    render(<PincodeCheck bookHref="/en#services" locale="en" t={en.pincode} tl={en.leads} />);
    type("848201");
    await check();
    expect(screen.getByTestId("pincode-not-served")).toHaveTextContent("Not in 848201 yet.");
    fireEvent.click(screen.getByRole("button", { name: en.pincode.notify }));
    expect(screen.getByTestId("lead-form-area")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: en.leads.submitArea })).toBeInTheDocument();
  });

  it("a bad PIN never leaves the page; server errors have their own words", async () => {
    render(<PincodeCheck bookHref="/en#services" locale="en" t={en.pincode} tl={en.leads} />);
    type("012345");
    await check();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent(en.pincode.invalid);
    expect(screen.getByLabelText(en.pincode.label)).toHaveAttribute("aria-invalid", "true");

    type("851101");
    for (const [res, text] of [
      [() => reply(429), en.pincode.busy],
      [() => reply(400), en.pincode.invalid],
      [() => reply(503), en.pincode.failed],
      [() => Promise.reject(new Error("offline")), en.pincode.failed],
    ] as const) {
      fetchMock.mockImplementationOnce(res);
      await check();
      expect(screen.getByRole("alert")).toHaveTextContent(text);
    }
  });

  it("only the latest check counts, and the button waits while checking", async () => {
    let first: (r: Response) => void = () => {};
    let second: (r: Response) => void = () => {};
    fetchMock.mockReturnValueOnce(new Promise((r) => (first = r))).mockReturnValueOnce(new Promise((r) => (second = r)));
    render(<PincodeCheck bookHref="/en#services" locale="en" t={en.pincode} tl={en.leads} />);
    type("851101");
    const form = screen.getByTestId("pincode-check").querySelector("form")!;
    await act(async () => void fireEvent.submit(form));
    expect(screen.getByRole("button", { name: en.pincode.checking })).toBeDisabled();
    type("848201");
    await act(async () => void fireEvent.submit(form));
    await act(async () => first(new Response(JSON.stringify({ served: true, city: "Begusarai" }))));
    expect(screen.queryByTestId("pincode-served")).toBeNull();
    expect(screen.getByRole("button", { name: en.pincode.checking })).toBeInTheDocument();
    await act(async () => second(new Response(JSON.stringify({ served: false, city: null }))));
    expect(screen.getByTestId("pincode-not-served")).toHaveTextContent("848201");
    expect(screen.getByRole("button", { name: en.pincode.check })).toBeEnabled();
  });

  it("a stale failure is ignored too", async () => {
    let fail: (e: Error) => void = () => {};
    fetchMock.mockReturnValueOnce(new Promise((_, r) => (fail = r))).mockReturnValueOnce(reply(200, { served: false, city: null }));
    render(<PincodeCheck bookHref="/en#services" locale="en" t={en.pincode} tl={en.leads} />);
    type("851101");
    const form = screen.getByTestId("pincode-check").querySelector("form")!;
    await act(async () => void fireEvent.submit(form));
    await act(async () => void fireEvent.submit(form));
    await act(async () => fail(new Error("late")));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByTestId("pincode-not-served")).toBeInTheDocument();
  });
});

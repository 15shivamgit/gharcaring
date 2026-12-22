import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import en from "@/messages/en.json";
import type { PublicScrapRate } from "@/lib/catalog/model";
import { ScrapWeighForm } from "./scrap-weigh-form";
import { PayScrap } from "./pay-scrap";

// P8-T18 (06 §16): the partner weighs the scrap, then pays the customer.

type Result = { ok: true } | { ok: false; code: string };
const actions = vi.hoisted(() => ({
  submitScrapOfferAction: vi.fn(async (..._args: unknown[]): Promise<Result> => ({ ok: true })),
  payScrapOfferAction: vi.fn(async (..._args: unknown[]): Promise<Result> => ({ ok: true })),
}));
vi.mock("@/lib/actions/partner-jobs", () => actions);
const router = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
const net = vi.hoisted(() => ({ offline: false }));
vi.mock("next/offline", () => ({ useOffline: () => net.offline }));

const t = en.scrap;
const rates: PublicScrapRate[] = [
  { key: "newspaper", en: "Newspaper", hi: "अख़बार", unit: "kg", rate_paise: 1400 },
  { key: "old_ac", en: "Old AC", hi: "", unit: "piece", rate_paise: 250000 },
];

beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.removeAttribute("open");
  };
});
beforeEach(() => {
  vi.clearAllMocks();
  actions.submitScrapOfferAction.mockResolvedValue({ ok: true });
  actions.payScrapOfferAction.mockResolvedValue({ ok: true });
  net.offline = false;
  Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
});

describe("ScrapWeighForm", () => {
  const view = (previous: { qty: Record<string, number>; note: string | null } | null = null, locale: "en" | "hi" = "en") =>
    render(<ScrapWeighForm bookingId="b1" rates={rates} previous={previous} locale={locale} t={t} te={en.errors} />);
  const box = (name: string) => screen.getByRole("textbox", { name });
  const send = () => act(async () => void fireEvent.click(screen.getByTestId("weigh-send")));

  it("totals as you type and sends grams / pieces with the note", async () => {
    view();
    expect(screen.getByTestId("weigh-total")).toHaveTextContent("₹0");
    fireEvent.change(box("Newspaper — kg"), { target: { value: "12.5" } });
    fireEvent.change(box("Old AC — pieces"), { target: { value: "1" } });
    fireEvent.change(screen.getByLabelText(t.noteLabel), { target: { value: "Dry paper only" } });
    expect(screen.getByTestId("weigh-total")).toHaveTextContent("₹2,675");
    await send();
    expect(actions.submitScrapOfferAction).toHaveBeenCalledWith("b1", { items: [{ key: "newspaper", qty: 12500 }, { key: "old_ac", qty: 1 }], note: "Dry paper only" });
    expect(router.push).toHaveBeenCalledWith("/en/partner/jobs/b1");
  });

  it("after a revision the boxes start from the previous offer (Hindi names fall back to English)", () => {
    view({ qty: { newspaper: 7000, old_ac: 2 }, note: "old" }, "hi");
    expect(box("अख़बार — kg")).toHaveValue("7");
    expect(box("Old AC — pieces")).toHaveValue("2");
    expect(screen.getByLabelText(t.noteLabel)).toHaveValue("old");
  });

  it("checks the boxes before sending: nothing entered, a bad weight", async () => {
    view();
    await send();
    expect(screen.getByText(t.enterOne)).toBeInTheDocument();
    fireEvent.change(box("Old AC — pieces"), { target: { value: "1.5" } });
    expect(box("Old AC — pieces")).toHaveAttribute("aria-invalid", "true");
    await send();
    expect(screen.getByText(t.badQty)).toBeInTheDocument();
    fireEvent.change(box("Old AC — pieces"), { target: { value: "101" } });
    await send();
    expect(actions.submitScrapOfferAction).not.toHaveBeenCalled();
  });

  it("server answers: moved on (refresh), an error code, unknown code, thrown offline / online; one send at a time", async () => {
    view();
    fireEvent.change(box("Newspaper — kg"), { target: { value: "3" } });
    actions.submitScrapOfferAction.mockResolvedValueOnce({ ok: false, code: "INVALID_TRANSITION" });
    await send();
    expect(router.refresh).toHaveBeenCalled();
    actions.submitScrapOfferAction.mockResolvedValueOnce({ ok: false, code: "SCRAP_INVALID" });
    await send();
    expect(screen.getByText(en.errors.SCRAP_INVALID)).toBeInTheDocument();
    actions.submitScrapOfferAction.mockResolvedValueOnce({ ok: false, code: "WHAT" });
    await send();
    expect(screen.getByText(en.errors.generic)).toBeInTheDocument();
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
    actions.submitScrapOfferAction.mockRejectedValueOnce(new Error("x"));
    await send();
    expect(screen.getByText(en.errors.network)).toBeInTheDocument();
    Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
    actions.submitScrapOfferAction.mockRejectedValueOnce(new Error("x"));
    await send();
    expect(screen.getByText(en.errors.generic)).toBeInTheDocument();

    let release: (r: Result) => void = () => {};
    actions.submitScrapOfferAction.mockImplementationOnce(() => new Promise<Result>((resolve) => (release = resolve)));
    const calls = actions.submitScrapOfferAction.mock.calls.length;
    await send();
    fireEvent.submit(screen.getByTestId("weigh-send").closest("form")!);
    expect(actions.submitScrapOfferAction.mock.calls.length).toBe(calls + 1);
    await act(async () => release({ ok: true }));
  });
});

describe("PayScrap", () => {
  const view = () => render(<PayScrap bookingId="b1" amountPaise={267500} amount="₹2,675" t={t} te={en.errors} />);
  const open = () => fireEvent.click(screen.getByTestId("job-action"));
  const confirm = () => act(async () => void fireEvent.click(screen.getByTestId("scrap-paid")));

  it("pays cash by default, or UPI when chosen", async () => {
    view();
    expect(screen.getByTestId("job-action")).toHaveTextContent("Pay the customer ₹2,675");
    open();
    await confirm();
    expect(actions.payScrapOfferAction).toHaveBeenCalledWith("b1", "cash", 267500);
    open();
    fireEvent.click(screen.getByLabelText(t.payUpi));
    await confirm();
    expect(actions.payScrapOfferAction).toHaveBeenLastCalledWith("b1", "upi_direct", 267500);
    open();
    const dialog = screen.getByRole("dialog", { name: t.payTitle });
    fireEvent.click(within(dialog).getByRole("button", { name: t.close }));
    expect(dialog).not.toHaveAttribute("open");
  });

  it("errors: moved on (refresh), a code, unknown, thrown offline / online; one tap at a time", async () => {
    view();
    open();
    const dialog = screen.getByRole("dialog", { name: t.payTitle });
    actions.payScrapOfferAction.mockResolvedValueOnce({ ok: false, code: "INVALID_TRANSITION" });
    await confirm();
    expect(router.refresh).toHaveBeenCalled();
    actions.payScrapOfferAction.mockResolvedValueOnce({ ok: false, code: "PAYMENT_MISMATCH" });
    await confirm();
    expect(within(dialog).getByText(en.errors.PAYMENT_MISMATCH)).toBeInTheDocument();
    actions.payScrapOfferAction.mockResolvedValueOnce({ ok: false, code: "WHAT" });
    await confirm();
    expect(within(dialog).getByText(en.errors.generic)).toBeInTheDocument();
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
    actions.payScrapOfferAction.mockRejectedValueOnce(new Error("x"));
    await confirm();
    expect(within(dialog).getByText(en.errors.network)).toBeInTheDocument();
    Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
    actions.payScrapOfferAction.mockRejectedValueOnce(new Error("x"));
    await confirm();
    expect(within(dialog).getByText(en.errors.generic)).toBeInTheDocument();

    let release: (r: Result) => void = () => {};
    actions.payScrapOfferAction.mockImplementationOnce(() => new Promise<Result>((resolve) => (release = resolve)));
    const calls = actions.payScrapOfferAction.mock.calls.length;
    await act(async () => {
      fireEvent.click(screen.getByTestId("scrap-paid"));
      fireEvent.click(screen.getByTestId("scrap-paid"));
    });
    expect(actions.payScrapOfferAction.mock.calls.length).toBe(calls + 1);
    await act(async () => release({ ok: true }));
    expect(dialog).not.toHaveAttribute("open");
  });
});

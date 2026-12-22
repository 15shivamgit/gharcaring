import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import en from "@/messages/en.json";
import hi from "@/messages/hi.json";
import type { ScrapOfferView } from "@/lib/data/bookings";
import { ScrapOfferCard, scrapQty, scrapRate } from "./scrap-offer-card";
import { ScrapOfferResponse } from "./scrap-offer-response";

// P8-T18 (06 §16): the customer's scrap offer, Accept / Decline, and the pickup slip.

type Result = { ok: true } | { ok: false; code: string };
const actions = vi.hoisted(() => ({ respondScrapOfferAction: vi.fn(async (..._args: unknown[]): Promise<Result> => ({ ok: true })) }));
vi.mock("@/lib/actions/bookings", () => actions);
const router = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
const net = vi.hoisted(() => ({ offline: false }));
vi.mock("next/offline", () => ({ useOffline: () => net.offline }));

const t = en.scrap;
const offer = (patch: Partial<ScrapOfferView> = {}): ScrapOfferView => ({
  id: "o1",
  status: "pending",
  items: [
    { key: "newspaper", en: "Newspaper", hi: "अख़बार", unit: "kg", qty: 12500, rate_paise: 1400, amount_paise: 17500 },
    { key: "old_ac", en: "Old AC", hi: "", unit: "piece", qty: 1, rate_paise: 250000, amount_paise: 250000 },
  ],
  totalPaise: 267500,
  note: null,
  respondedAt: null,
  paidMethod: null,
  paidAt: null,
  createdAt: new Date("2026-12-21T05:00:00Z"),
  ...patch,
});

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
  actions.respondScrapOfferAction.mockResolvedValue({ ok: true });
  net.offline = false;
  Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
});

describe("scrap quantities and rates", () => {
  it("says kg / pieces and per kg / per piece in the reader's language", () => {
    expect(scrapQty("kg", 12500, t)).toBe("12.5 kg");
    expect(scrapQty("piece", 3, hi.scrap)).toBe("3 पीस");
    expect(scrapRate("kg", 1400, "en", t)).toBe("₹14 / kg");
    expect(scrapRate("piece", 50000, "en", t)).toBe("₹500 / piece");
  });
});

describe("ScrapOfferCard", () => {
  it("a pending offer: lines, You get, waiting badge; Hindi falls back to English", () => {
    render(<ScrapOfferCard offer={offer({ note: "Wet paper not taken" })} code="GC2612-00001" locale="hi" t={hi.scrap} />);
    const lines = screen.getAllByTestId("scrap-line");
    expect(lines[0]).toHaveTextContent("अख़बार");
    expect(lines[0]).toHaveTextContent("12.5 किलो × ₹14 / किलो");
    expect(lines[1]).toHaveTextContent("Old AC");
    expect(screen.getByTestId("scrap-status")).toHaveTextContent(hi.scrap.statusPending);
    expect(screen.getByTestId("scrap-total")).toHaveTextContent("₹2,675");
    expect(screen.getByText("Wet paper not taken")).toBeInTheDocument();
  });

  it("accepted, declined and the paid pickup slip", () => {
    const { rerender } = render(<ScrapOfferCard offer={offer({ status: "accepted" })} code="GC1" locale="en" t={t} />);
    expect(screen.getByText(/your partner pays you ₹2,675 now/)).toBeInTheDocument();
    rerender(<ScrapOfferCard offer={offer({ status: "declined", respondedAt: new Date() })} code="GC1" locale="en" t={t} />);
    expect(screen.getByTestId("scrap-status")).toHaveTextContent(t.statusDeclined);
    expect(screen.getByText(t.declinedNote)).toBeInTheDocument();
    rerender(<ScrapOfferCard offer={offer({ status: "accepted", paidMethod: "cash", paidAt: new Date("2026-12-21T06:00:00Z") })} code="GC1" locale="en" t={t} />);
    expect(screen.getByRole("heading", { name: t.slipTitle })).toBeInTheDocument();
    const slip = screen.getByTestId("scrap-slip");
    expect(slip).toHaveTextContent("Cash");
    expect(slip).toHaveTextContent("GC1");
    rerender(<ScrapOfferCard offer={offer({ status: "accepted", paidMethod: "upi_direct", paidAt: new Date() })} code="GC1" locale="en" t={t} />);
    expect(screen.getByTestId("scrap-slip")).toHaveTextContent("UPI");
  });

  it("speaks to the partner on the partner's job page", () => {
    const card = (o: Parameters<typeof offer>[0]) => <ScrapOfferCard offer={offer(o)} code="GC1" locale="en" t={t} viewer="partner" />;
    const { rerender } = render(card({}));
    expect(screen.getByTestId("scrap-status")).toHaveTextContent(t.statusWaitingCustomer);
    expect(screen.getByText(t.customerGets)).toBeInTheDocument();
    rerender(card({ status: "accepted" }));
    expect(screen.getByText(/pay the customer ₹2,675 now/)).toBeInTheDocument();
    rerender(card({ status: "declined", respondedAt: new Date() }));
    expect(screen.getByText(t.declinedNotePartner)).toBeInTheDocument();
    rerender(card({ status: "accepted", paidMethod: "cash", paidAt: new Date() }));
    expect(screen.getByText(t.paidToCustomer)).toBeInTheDocument();
  });
});

describe("ScrapOfferResponse", () => {
  const view = () => render(<ScrapOfferResponse offerId="o1" t={t} te={en.errors} />);

  it("Accept sends accept = true", async () => {
    view();
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: t.accept })));
    expect(actions.respondScrapOfferAction).toHaveBeenCalledWith("o1", true, null);
  });

  it("Decline opens the sheet and sends the reason", async () => {
    view();
    fireEvent.click(screen.getByRole("button", { name: t.decline }));
    const dialog = screen.getByRole("dialog", { name: t.declineTitle });
    fireEvent.change(within(dialog).getByLabelText(t.reason), { target: { value: "Too low" } });
    await act(async () => void fireEvent.click(within(dialog).getByRole("button", { name: t.declineConfirm })));
    expect(actions.respondScrapOfferAction).toHaveBeenCalledWith("o1", false, "Too low");
    expect(dialog).not.toHaveAttribute("open");
  });

  it("shows errors: answered meanwhile (refresh), unknown code, a thrown request offline", async () => {
    view();
    actions.respondScrapOfferAction.mockResolvedValueOnce({ ok: false, code: "INVALID_TRANSITION" });
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: t.accept })));
    expect(router.refresh).toHaveBeenCalled();
    expect(screen.getByText(en.errors.INVALID_TRANSITION)).toBeInTheDocument();

    actions.respondScrapOfferAction.mockResolvedValueOnce({ ok: false, code: "SOMETHING_ELSE" });
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: t.accept })));
    expect(screen.getByText(en.errors.generic)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: t.decline }));
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
    actions.respondScrapOfferAction.mockRejectedValueOnce(new Error("offline"));
    const dialog = screen.getByRole("dialog", { name: t.declineTitle });
    await act(async () => void fireEvent.click(within(dialog).getByRole("button", { name: t.declineConfirm })));
    expect(within(dialog).getByText(en.errors.network)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: t.close }));
  });

  it("a thrown request online is generic; a second tap while sending is ignored", async () => {
    view();
    let release: (r: Result) => void = () => {};
    actions.respondScrapOfferAction.mockImplementationOnce(() => new Promise<Result>((resolve) => (release = resolve)));
    const accept = screen.getByRole("button", { name: t.accept });
    // Two taps before React re-renders the disabled button: the second is ignored.
    await act(async () => {
      fireEvent.click(accept);
      fireEvent.click(accept);
    });
    expect(actions.respondScrapOfferAction).toHaveBeenCalledTimes(1);
    await act(async () => release({ ok: true }));
    actions.respondScrapOfferAction.mockRejectedValueOnce(new Error("boom"));
    await act(async () => void fireEvent.click(accept));
    expect(screen.getByText(en.errors.generic)).toBeInTheDocument();
  });
});

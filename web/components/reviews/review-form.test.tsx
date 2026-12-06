import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import en from "@/messages/en.json";
import { ReviewForm } from "./review-form";

// P6-T07: the rate page's form — stars, tags that follow them, comment, one send.

const actions = vi.hoisted(() => ({ submitReviewAction: vi.fn(async (..._args: unknown[]) => ({ ok: true }) as { ok: true } | { ok: false; code: string }) }));
vi.mock("@/lib/actions/reviews", () => actions);
const router = vi.hoisted(() => ({ replace: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
const net = vi.hoisted(() => ({ offline: false }));
vi.mock("next/offline", () => ({ useOffline: () => net.offline }));

const t = en.reviews;
const star = (n: number) => screen.getByRole("radio", { name: new RegExp(`^${n} of 5 stars`) });
const tag = (label: string) => screen.queryByRole("checkbox", { name: label });
const submit = () => act(async () => void fireEvent.click(screen.getByRole("button", { name: t.submit })));
const form = () => render(<ReviewForm bookingId="b1" doneHref="/en/app/bookings/b1" t={t} te={en.errors} />);

beforeEach(() => {
  vi.clearAllMocks();
  net.offline = false;
  Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
});

describe("ReviewForm", () => {
  it("stars are a labelled radio group; the word follows the choice", () => {
    form();
    expect(screen.getAllByRole("radio")).toHaveLength(5);
    expect(star(4)).toHaveAccessibleName("4 of 5 stars · Good");
    expect(screen.getByTestId("star-word")).toHaveTextContent("");
    fireEvent.click(star(5));
    expect(star(5)).toBeChecked();
    expect(screen.getByTestId("star-word")).toHaveTextContent("Excellent");
  });

  it("no tags before a choice; good ones for 4–5, what went wrong for 1–3; switching sets clears them", () => {
    form();
    expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
    fireEvent.click(star(5));
    expect(screen.getByText(t.tagsGood)).toBeInTheDocument();
    fireEvent.click(tag("Punctual")!);
    expect(tag("Punctual")).toBeChecked();
    fireEvent.click(star(4)); // same set: kept
    expect(tag("Punctual")).toBeChecked();
    fireEvent.click(tag("Punctual")!);
    expect(tag("Punctual")).not.toBeChecked();
    fireEvent.click(tag("Polite")!);
    fireEvent.click(star(2)); // the other set: cleared
    expect(screen.getByText(t.tagsBad)).toBeInTheDocument();
    expect(tag("Polite")).toBeNull();
    expect(screen.getAllByRole("checkbox").every((c) => !(c as HTMLInputElement).checked)).toBe(true);
  });

  it("asks for stars first; then sends stars, tags and comment once and opens the booking with “Thank you”", async () => {
    form();
    await submit();
    expect(screen.getByText(t.pickStars)).toBeInTheDocument();
    expect(actions.submitReviewAction).not.toHaveBeenCalled();

    fireEvent.click(star(3));
    expect(screen.queryByText(t.pickStars)).toBeNull();
    fireEvent.click(tag("Late")!);
    fireEvent.change(screen.getByLabelText(t.comment), { target: { value: "Came an hour late" } });
    expect(screen.getByText("17 / 500")).toBeInTheDocument();
    await submit();
    expect(actions.submitReviewAction).toHaveBeenCalledWith("b1", { rating: 3, tags: ["late"], comment: "Came an hour late" });
    expect(router.replace).toHaveBeenCalledWith("/en/app/bookings/b1?rated=1");
  });

  it("refused: the message; rated already, too late or not completed also reloads the page", async () => {
    form();
    fireEvent.click(star(5));
    actions.submitReviewAction.mockResolvedValueOnce({ ok: false, code: "ALREADY_REVIEWED" });
    await submit();
    expect(screen.getByText(en.errors.ALREADY_REVIEWED)).toBeInTheDocument();
    expect(router.refresh).toHaveBeenCalledTimes(1);

    actions.submitReviewAction.mockResolvedValueOnce({ ok: false, code: "SOMETHING_NEW" });
    await submit();
    expect(screen.getByText(en.errors.generic)).toBeInTheDocument();
    expect(router.refresh).toHaveBeenCalledTimes(1);
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("offline (P6-T08): Submit is disabled until the connection is back", () => {
    net.offline = true;
    const { rerender } = form();
    fireEvent.click(star(5));
    expect(screen.getByRole("button", { name: t.submit })).toBeDisabled();
    net.offline = false;
    rerender(<ReviewForm bookingId="b1" doneHref="/en/app/bookings/b1" t={t} te={en.errors} />);
    expect(screen.getByRole("button", { name: t.submit })).toBeEnabled();
  });

  it("a failed request: generic, or offline; a second tap while sending sends nothing more", async () => {
    form();
    fireEvent.click(star(4));
    actions.submitReviewAction.mockRejectedValueOnce(new Error("down"));
    await submit();
    expect(screen.getByText(en.errors.generic)).toBeInTheDocument();
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
    actions.submitReviewAction.mockRejectedValueOnce(new Error("offline"));
    await submit();
    expect(screen.getByText(en.errors.network)).toBeInTheDocument();

    let answer: (v: { ok: true }) => void = () => undefined;
    actions.submitReviewAction.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    const button = screen.getByRole("button", { name: t.submit });
    await act(async () => {
      fireEvent.click(button);
      fireEvent.submit(button.closest("form")!);
    });
    expect(actions.submitReviewAction).toHaveBeenCalledTimes(3);
    expect(button).toBeDisabled();
    await act(async () => answer({ ok: true }));
  });
});

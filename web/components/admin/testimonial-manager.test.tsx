import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import en from "@/messages/en.json";
import { TestimonialManager, testimonialFieldLabel, type AdminTestimonialView } from "./testimonial-manager";

// AC-T12 (09 §7.3 "How AC-T12 builds it"): Website → Testimonials.

type Result = { ok: true; value?: unknown } | { ok: false; code: string; detail?: string };
const actions = vi.hoisted(() => ({
  saveTestimonialAction: vi.fn(async (..._args: unknown[]): Promise<Result> => ({ ok: true, value: { id: "x", updatedAt: "2026-12-13T06:00:00.000Z" } })),
  deleteTestimonialAction: vi.fn(async (..._args: unknown[]): Promise<Result> => ({ ok: true, value: {} })),
  moveTestimonialAction: vi.fn(async (..._args: unknown[]): Promise<Result> => ({ ok: true, value: {} })),
}));
vi.mock("@/lib/actions/admin-cms-lists", () => actions);

const t = en.admin.testimonials;
const te = en.errors;

const item = (over: Partial<AdminTestimonialView>): AdminTestimonialView => ({
  id: "t1",
  name: "Ravi K.",
  city: "patna",
  textEn: "Fixed my AC in an hour.",
  textHi: "एक घंटे में AC ठीक।",
  rating: 5,
  photoAssetId: null,
  reviewId: null,
  consent: true,
  isPublished: true,
  updatedAt: "2026-12-13T05:00:00.000Z",
  ...over,
});
const items = [item({}), item({ id: "t2", name: "", city: null, rating: 4, consent: false, isPublished: false, reviewId: "r-old" })];
const reviews = [
  { id: "r1", rating: 5, comment: "Very polite technician, clean work and fair price. Would book again for sure, thank you!", service: "AC Repair", city: "begusarai", when: "10 Dec 2026" },
  { id: "r2", rating: 4, comment: "Good.", service: "RO Service", city: null, when: "9 Dec 2026" },
];
const media = [{ id: "m1", name: "ravi.webp", width: 200, height: 100, altEn: "Ravi" }];

type Props = Parameters<typeof TestimonialManager>[0];
const show = (props: Partial<Props> = {}) =>
  render(<TestimonialManager items={items} reviews={reviews} media={media} libraryHref="/en/admin/website/media" canPublish locale="en" t={t} te={te} {...props} />);
const click = (name: string | RegExp, scope: HTMLElement = document.body) => act(async () => void fireEvent.click(within(scope).getByRole("button", { name })));
const form = () => screen.getByTestId("testimonial-form");
const field = (label: string) => within(form()).getByLabelText(label);
const change = (el: HTMLElement, value: string) => act(async () => void fireEvent.change(el, { target: { value } }));

beforeEach(() => {
  vi.clearAllMocks();
  Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
});

describe("testimonialFieldLabel", () => {
  it("names the fields publishing needs", () => {
    expect(testimonialFieldLabel("name", t)).toBe(t.name);
    expect(testimonialFieldLabel("textHi", t)).toBe(`${t.text} · ${t.hindi}`);
    expect(testimonialFieldLabel("consent", t)).toBe(t.consentShort);
    expect(testimonialFieldLabel("odd", t)).toBe("odd");
  });
});

describe("the list", () => {
  it("name, city, stars, state, consent and a review link", () => {
    show();
    expect(screen.getByTestId("testimonial-row-t1")).toHaveTextContent(`Ravi K. · Patna★★★★★Fixed my AC in an hour.${t.live}${t.consentGiven}`);
    expect(within(screen.getByTestId("testimonial-row-t1")).getByRole("img", { name: "5 out of 5 stars" })).toBeInTheDocument();
    expect(screen.getByTestId("testimonial-row-t2")).toHaveTextContent(`${t.untitled}★★★★☆`);
    expect(screen.getByTestId("testimonial-row-t2")).toHaveTextContent(`${t.notLive}${t.noConsent}${t.fromReviewChip}`);
  });

  it("in Hindi the city is in Hindi; none yet says the section stays hidden", () => {
    const { unmount } = show({ locale: "hi" });
    expect(screen.getByTestId("testimonial-row-t1")).toHaveTextContent("पटना");
    unmount();
    show({ items: [] });
    expect(screen.getByText(t.empty)).toBeInTheDocument();
  });

  it("Move up / down", async () => {
    show();
    expect(screen.getByRole("button", { name: `${t.moveUp}: Ravi K.` })).toBeDisabled();
    expect(screen.getByRole("button", { name: `${t.moveDown}: ${t.untitled}` })).toBeDisabled();
    await click(`${t.moveDown}: Ravi K.`);
    expect(actions.moveTestimonialAction).toHaveBeenCalledWith({ id: "t1", direction: "down" });
    await click(`${t.moveUp}: ${t.untitled}`);
    expect(actions.moveTestimonialAction).toHaveBeenLastCalledWith({ id: "t2", direction: "up" });
    expect(screen.getByRole("status")).toHaveTextContent(t.moved);
  });
});

describe("the form", () => {
  it("from a review: rating locked, English text and city filled; back to none unlocks", async () => {
    show();
    await click(t.newTestimonial);
    expect(within(form()).getByRole("heading")).toHaveTextContent(t.newTitle);
    const review = field(t.fromReview);
    expect(within(review).getByRole("option", { name: /^★★★★★ · Very polite technician, clean work and fair price\. Would .*… · AC Repair · 10 Dec 2026$/ })).toBeInTheDocument();
    await change(review, "r1");
    expect(field(t.rating)).toBeDisabled();
    expect(within(form()).getByText(t.ratingFromReview)).toBeInTheDocument();
    expect(field(`${t.text} · ${t.english}`)).toHaveValue(reviews[0]!.comment);
    expect(field(t.city)).toHaveValue("begusarai");
    // A text already typed is kept when another review is picked.
    await change(review, "r2");
    expect(field(`${t.text} · ${t.english}`)).toHaveValue(reviews[0]!.comment);
    expect(field(t.rating)).toHaveValue("4");
    await change(review, "");
    expect(field(t.rating)).toBeEnabled();

    await change(field(t.name), "Sunita");
    await change(field(t.city), "");
    await change(field(t.rating), "3");
    await change(field(`${t.text} · ${t.hindi}`), "बहुत अच्छा।");
    await change(field(t.photo), "m1");
    expect(within(form()).getByRole("img", { name: "Ravi" })).toHaveAttribute("height", "32");
    await act(async () => void fireEvent.click(field(t.consent)));
    await act(async () => void fireEvent.click(field(t.liveLabel)));
    await click(t.save, form());
    expect(actions.saveTestimonialAction).toHaveBeenCalledWith({
      name: "Sunita",
      city: null,
      textEn: reviews[0]!.comment,
      textHi: "बहुत अच्छा।",
      rating: 3,
      photoAssetId: "m1",
      reviewId: null,
      consent: true,
      isPublished: true,
      loaded: null,
    });
    expect(screen.queryByTestId("testimonial-form")).toBeNull();
    expect(screen.getByRole("status")).toHaveTextContent(t.saved);
  });

  it("Edit keeps a review no longer listed; refusals show in the form", async () => {
    show();
    await click(`${t.edit}: ${t.untitled}`);
    expect(within(form()).getByRole("heading")).toHaveTextContent(t.editTitle);
    expect(field(t.fromReview)).toHaveValue("r-old");
    await change(field(t.photo), "m1");
    await change(field(t.photo), "");
    expect(within(form()).queryByRole("img")).toBeNull();
    actions.saveTestimonialAction.mockResolvedValueOnce({ ok: false, code: "CONTENT_INCOMPLETE", detail: "name,consent" });
    await click(t.save, form());
    expect(actions.saveTestimonialAction).toHaveBeenCalledWith(expect.objectContaining({ id: "t2", reviewId: "r-old", loaded: "2026-12-13T05:00:00.000Z" }));
    expect(within(form()).getByTestId("testimonial-problems")).toHaveTextContent(`${t.name}${t.consentShort}`);
    actions.saveTestimonialAction.mockResolvedValueOnce({ ok: false, code: "VALIDATION" });
    await click(t.save, form());
    expect(within(form()).getByRole("alert")).toHaveTextContent(te.VALIDATION);
    actions.saveTestimonialAction.mockRejectedValueOnce(new Error("down"));
    await click(t.save, form());
    expect(within(form()).getByRole("alert")).toHaveTextContent(te.generic);
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
    actions.saveTestimonialAction.mockRejectedValueOnce(new Error("down"));
    await click(t.save, form());
    expect(within(form()).getByRole("alert")).toHaveTextContent(te.network);
    await click(t.cancel, form());
    expect(screen.queryByTestId("testimonial-form")).toBeNull();
  });

  it("Delete asks first", async () => {
    show();
    await click(`${t.edit}: Ravi K.`);
    await click(t.delete, form());
    await click(t.keep, form());
    await click(t.delete, form());
    await click(t.deleteYes, form());
    expect(actions.deleteTestimonialAction).toHaveBeenCalledWith("t1");
    expect(screen.getByRole("status")).toHaveTextContent(t.deleted);
  });

  it("without publish rights: Live can't be ticked", async () => {
    show({ canPublish: false });
    await click(t.newTestimonial);
    expect(field(t.liveLabel)).toBeDisabled();
    expect(within(form()).getByText(t.noPublish)).toBeInTheDocument();
  });
});

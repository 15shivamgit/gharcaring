import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import en from "@/messages/en.json";
import type { TokenValues } from "@/lib/cms/tokens";
import { FaqManager, faqFieldLabel, type AdminFaqView } from "./faq-manager";

// AC-T12 (09 §7.3 "How AC-T12 builds it"): Website → FAQs.

type Result = { ok: true; value?: unknown } | { ok: false; code: string; detail?: string };
const actions = vi.hoisted(() => ({
  saveFaqAction: vi.fn(async (..._args: unknown[]): Promise<Result> => ({ ok: true, value: { id: "x", updatedAt: "2026-12-13T06:00:00.000Z" } })),
  deleteFaqAction: vi.fn(async (..._args: unknown[]): Promise<Result> => ({ ok: true, value: {} })),
  moveFaqAction: vi.fn(async (..._args: unknown[]): Promise<Result> => ({ ok: true, value: {} })),
  adoptBuiltinFaqsAction: vi.fn(async (..._args: unknown[]): Promise<Result> => ({ ok: true, value: { count: 13 } })),
}));
vi.mock("@/lib/actions/admin-cms-lists", () => actions);

const t = en.admin.faqs;
const te = en.errors;
const categories = Object.fromEntries(Object.entries(en.faq.sections).map(([k, v]) => [k, v.title])) as Parameters<typeof FaqManager>[0]["categories"];
const values: TokenValues = { tokens: { warranty_days: "30" }, conditions: {}, labels: { warranty_days: "Warranty (days)" } };

const faq = (over: Partial<AdminFaqView>): AdminFaqView => ({
  id: "f1",
  category: "booking",
  qEn: "How do I book?",
  qHi: "कैसे बुक करें?",
  aEn: "Pick a service.",
  aHi: "सर्विस चुनें।",
  showOn: ["faq"],
  serviceId: null,
  sort: 0,
  isPublished: true,
  updatedAt: "2026-12-13T05:00:00.000Z",
  ...over,
});
const faqs = [
  faq({}),
  faq({ id: "f2", qEn: "Can I change the time?", isPublished: false, showOn: ["faq", "home"], sort: 1 }),
  faq({ id: "f3", category: "fees", qEn: "", showOn: ["service"], serviceId: "svc-ac" }),
  faq({ id: "f4", category: "fees", qEn: "Any service?", showOn: ["service"], sort: 1 }),
  faq({ id: "f5", category: "fees", qEn: "Old service?", showOn: ["service"], serviceId: "svc-gone", sort: 2 }),
];

type Props = Parameters<typeof FaqManager>[0];
const show = (props: Partial<Props> = {}) =>
  render(
    <FaqManager
      faqs={faqs}
      builtin={[]}
      categories={categories}
      services={[{ id: "svc-ac", name: "AC Repair" }]}
      values={{ en: values, hi: values }}
      insert={[{ name: "warranty_days", label: "Warranty (days)", kind: "token" }]}
      canPublish
      t={t}
      te={te}
      tm={en.admin.pageEditor.markdown}
      {...props}
    />,
  );
const click = (name: string | RegExp, scope: HTMLElement = document.body) => act(async () => void fireEvent.click(within(scope).getByRole("button", { name })));
const form = () => screen.getByTestId("faq-form");
const lang = (l: "en" | "hi") => within(form()).getByTestId(`faq-${l}`);
const change = (el: HTMLElement, value: string) => act(async () => void fireEvent.change(el, { target: { value } }));

beforeEach(() => {
  vi.clearAllMocks();
  Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
});

describe("faqFieldLabel", () => {
  it("names the field and its language", () => {
    expect(faqFieldLabel("showOn", t)).toBe(t.showOn);
    expect(faqFieldLabel("qEn", t)).toBe(`${t.question} · ${t.english}`);
    expect(faqFieldLabel("aHi", t)).toBe(`${t.answer} · ${t.hindi}`);
    expect(faqFieldLabel("placeholdersHi", t)).toBe(`${t.placeholders} · ${t.hindi}`);
    expect(faqFieldLabel("oddEn", t)).toBe(`oddEn · ${t.english}`);
  });
});

describe("built-in questions", () => {
  const builtin = [faq({ id: "builtin:booking-how" }), faq({ id: "builtin:fees-inspection", category: "fees", qEn: "What is the inspection fee?" })];

  it("lists them by category and copies them with Start editing these", async () => {
    show({ faqs: [], builtin });
    const box = screen.getByTestId("faq-builtin");
    expect(box).toHaveTextContent(en.faq.sections.fees.title);
    expect(box).toHaveTextContent("What is the inspection fee?");
    await click(t.adopt);
    expect(actions.adoptBuiltinFaqsAction).toHaveBeenCalled();
    expect(screen.getByRole("status")).toHaveTextContent(t.adopted);
    actions.adoptBuiltinFaqsAction.mockResolvedValueOnce({ ok: false, code: "CONTENT_CHANGED" });
    await click(t.adopt);
    expect(screen.getByRole("alert")).toHaveTextContent(te.CONTENT_CHANGED);
  });

  it("without publish rights: a note instead of the button", () => {
    show({ faqs: [], builtin, canPublish: false });
    expect(screen.queryByRole("button", { name: t.adopt })).toBeNull();
    expect(screen.getByText(t.adoptNoRights)).toBeInTheDocument();
  });
});

describe("the list", () => {
  it("groups by category with state, places and service; empty categories say so", () => {
    show();
    const first = screen.getByTestId("faq-row-f1");
    expect(first).toHaveTextContent(`How do I book?${t.live}${t.places.faq}`);
    expect(screen.getByTestId("faq-row-f2")).toHaveTextContent(`${t.notLive}${t.places.faq}${t.places.home}`);
    expect(screen.getByTestId("faq-row-f3")).toHaveTextContent(`${t.untitled}${t.live}${t.places.service}AC Repair`);
    expect(screen.getByTestId("faq-row-f4")).toHaveTextContent(t.allServices);
    expect(screen.getByTestId("faq-row-f5")).toHaveTextContent(`${t.places.service}—`);
    expect(screen.getAllByText(t.emptyCategory)).toHaveLength(4);
  });

  it("Move up / down within the category", async () => {
    show();
    expect(within(screen.getByTestId("faq-row-f1")).getByRole("button", { name: `${t.moveUp}: How do I book?` })).toBeDisabled();
    expect(within(screen.getByTestId("faq-row-f2")).getByRole("button", { name: `${t.moveDown}: Can I change the time?` })).toBeDisabled();
    await click(`${t.moveDown}: How do I book?`);
    expect(actions.moveFaqAction).toHaveBeenCalledWith({ id: "f1", direction: "down" });
    expect(screen.getByRole("status")).toHaveTextContent(t.moved);
    await click(`${t.moveUp}: Can I change the time?`);
    expect(actions.moveFaqAction).toHaveBeenLastCalledWith({ id: "f2", direction: "up" });
  });
});

describe("the form", () => {
  it("a new question: category, places, service, both languages, live", async () => {
    show();
    await click(t.newQuestion);
    expect(within(form()).getByRole("heading")).toHaveTextContent(t.newTitle);
    expect(within(form()).queryByRole("button", { name: t.delete })).toBeNull();
    await change(within(form()).getByLabelText(t.category), "fees");
    const service = within(form()).getByLabelText(t.service);
    expect(service).toBeDisabled();
    await act(async () => void fireEvent.click(within(form()).getByLabelText(t.places.service)));
    await act(async () => void fireEvent.click(within(form()).getByLabelText(t.places.faq)));
    await act(async () => void fireEvent.click(within(form()).getByLabelText(t.places.home)));
    expect(service).toBeEnabled();
    await change(service, "");
    await change(service, "svc-ac");
    await change(within(lang("en")).getByLabelText(t.question), "Is gas extra?");
    await change(within(lang("en")).getByLabelText(t.answer), "Yes, see the rate card.");
    await change(within(lang("hi")).getByLabelText(t.question), "गैस अलग है?");
    await change(within(lang("hi")).getByLabelText(t.answer), "हाँ।");
    await act(async () => void fireEvent.click(within(form()).getByLabelText(t.liveLabel)));
    await click(t.save, form());
    expect(actions.saveFaqAction).toHaveBeenCalledWith({
      category: "fees",
      qEn: "Is gas extra?",
      qHi: "गैस अलग है?",
      aEn: "Yes, see the rate card.",
      aHi: "हाँ।",
      showOn: ["home", "service"],
      serviceId: "svc-ac",
      isPublished: true,
      loaded: null,
    });
    expect(screen.queryByTestId("faq-form")).toBeNull();
    expect(screen.getByRole("status")).toHaveTextContent(t.saved);
  });

  it("Edit fills the form and saves with the loaded time; refusals are shown in the form", async () => {
    show();
    await click(`${t.edit}: Can I change the time?`);
    expect(within(form()).getByRole("heading")).toHaveTextContent(t.editTitle);
    expect(within(lang("hi")).getByLabelText(t.question)).toHaveValue("कैसे बुक करें?");
    expect(within(form()).getByLabelText(t.places.home)).toBeChecked();
    actions.saveFaqAction.mockResolvedValueOnce({ ok: false, code: "CONTENT_INCOMPLETE", detail: "qHi,showOn,tokensEn" });
    await click(t.save, form());
    expect(actions.saveFaqAction).toHaveBeenCalledWith(expect.objectContaining({ id: "f2", loaded: "2026-12-13T05:00:00.000Z", isPublished: false }));
    expect(within(form()).getByRole("alert")).toHaveTextContent(t.incomplete);
    expect(within(form()).getByTestId("faq-problems")).toHaveTextContent(`${t.question} · ${t.hindi}${t.showOn}${t.tokens} · ${t.english}`);
    actions.saveFaqAction.mockResolvedValueOnce({ ok: false, code: "CONTENT_CHANGED" });
    await click(t.save, form());
    expect(within(form()).getByRole("alert")).toHaveTextContent(te.CONTENT_CHANGED);
    actions.saveFaqAction.mockRejectedValueOnce(new Error("down"));
    await click(t.save, form());
    expect(within(form()).getByRole("alert")).toHaveTextContent(te.generic);
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
    actions.saveFaqAction.mockRejectedValueOnce(new Error("down"));
    await click(t.save, form());
    expect(within(form()).getByRole("alert")).toHaveTextContent(te.network);
    await click(t.cancel, form());
    expect(screen.queryByTestId("faq-form")).toBeNull();
  });

  it("Delete asks first; Keep goes back", async () => {
    show();
    await click(`${t.edit}: How do I book?`);
    await click(t.delete, form());
    await click(t.keep, form());
    expect(actions.deleteFaqAction).not.toHaveBeenCalled();
    await click(t.delete, form());
    expect(within(form()).getByText(t.confirmDelete)).toBeInTheDocument();
    await click(t.deleteYes, form());
    expect(actions.deleteFaqAction).toHaveBeenCalledWith("f1");
    expect(screen.getByRole("status")).toHaveTextContent(t.deleted);
    expect(screen.queryByTestId("faq-form")).toBeNull();
  });

  it("without publish rights: Live can't be ticked", async () => {
    show({ canPublish: false });
    await click(t.newQuestion);
    expect(within(form()).getByLabelText(t.liveLabel)).toBeDisabled();
    expect(within(form()).getByText(t.noPublish)).toBeInTheDocument();
  });
});

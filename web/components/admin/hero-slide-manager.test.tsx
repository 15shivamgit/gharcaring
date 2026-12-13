import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import en from "@/messages/en.json";
import type { TokenValues } from "@/lib/cms/tokens";
import { HeroSlideManager, slideFieldLabel, type AdminSlideView } from "./hero-slide-manager";

// AC-T18 (09 §7.3 "How AC-T18 builds it", §7.5): Website → Hero slides.

type Result = { ok: true; value?: unknown } | { ok: false; code: string; detail?: string };
const actions = vi.hoisted(() => ({
  saveHeroSlideAction: vi.fn(async (..._args: unknown[]): Promise<Result> => ({ ok: true, value: { id: "x", updatedAt: "2026-12-13T06:00:00.000Z" } })),
  deleteHeroSlideAction: vi.fn(async (..._args: unknown[]): Promise<Result> => ({ ok: true, value: {} })),
  reorderHeroSlidesAction: vi.fn(async (..._args: unknown[]): Promise<Result> => ({ ok: true, value: {} })),
}));
vi.mock("@/lib/actions/admin-hero-slides", () => actions);

const t = en.admin.slides;
const values: TokenValues = { tokens: { warranty_days: "30" }, conditions: {}, labels: { warranty_days: "Warranty days" } };
const media = [
  { id: "img1", name: "ac-hero.webp", width: 1200, height: 800, altEn: "A technician fixing an AC" },
  { id: "img2", name: "phone.webp", width: 600, height: 800, altEn: "" },
];

const item = (over: Partial<AdminSlideView>): AdminSlideView => ({
  id: "s1",
  titleEn: "{{warranty_days}}-day warranty",
  titleHi: "वारंटी",
  subtitleEn: "Same day",
  subtitleHi: "उसी दिन",
  ctaLabelEn: "Book now",
  ctaLabelHi: "अभी बुक करें",
  link: "/services/ac-repair",
  desktopAssetId: "img1",
  mobileAssetId: "img2",
  startsAt: "2026-12-01T03:30:00.000Z",
  endsAt: "2027-01-31T18:29:00.000Z",
  isPublished: true,
  updatedAt: "2026-12-13T05:00:00.000Z",
  state: "live",
  hidden: false,
  ...over,
});
const slides = [
  item({}),
  item({ id: "s2", titleEn: "", isPublished: false, state: "draft", startsAt: null, endsAt: null, desktopAssetId: null, mobileAssetId: null, link: null }),
  item({ id: "s3", titleEn: "Diwali", state: "live", hidden: true, startsAt: null }),
];

type Props = Parameters<typeof HeroSlideManager>[0];
const renderManager = (over: Partial<Props> = {}) =>
  render(
    <HeroSlideManager
      slides={slides}
      media={media}
      values={{ en: values, hi: values }}
      tokens={[{ name: "warranty_days", label: "Warranty days" }]}
      canPublish
      locale="en"
      t={t}
      te={en.errors}
      {...over}
    />,
  );

const form = () => screen.getByTestId("slide-form");
const titles = () => screen.getAllByTestId(/^slide-row-/).map((r) => r.getAttribute("data-testid"));
const flush = () => act(async () => {});

beforeEach(() => vi.clearAllMocks());

describe("slideFieldLabel", () => {
  it("names the fields the server sends back", () => {
    expect(slideFieldLabel("titleHi", t)).toBe(`${t.titleLabel} · ${t.hindi}`);
    expect(slideFieldLabel("ctaEn", t)).toBe(`${t.cta} · ${t.english}`);
    expect(slideFieldLabel("tokensHi", t)).toBe(`${t.tokens} · ${t.hindi}`);
    expect(slideFieldLabel("placeholdersEn", t)).toBe(`${t.placeholders} · ${t.english}`);
    expect(slideFieldLabel("subtitle", t)).toBe(t.subtitleBoth);
    expect(slideFieldLabel("desktopImage", t)).toBe(t.desktopImage);
    expect(slideFieldLabel("desktopAlt", t)).toBe(t.desktopAlt);
    expect(slideFieldLabel("window", t)).toBe(t.window);
    expect(slideFieldLabel("other", t)).toBe(`other · ${t.english}`);
  });
});

describe("HeroSlideManager", () => {
  it("lists the slides in order with picture, state, 'not shown' and window", () => {
    renderManager();
    expect(screen.getByRole("list", { name: t.listLabel })).toBeInTheDocument();
    expect(titles()).toEqual(["slide-row-s1", "slide-row-s2", "slide-row-s3"]);
    const first = screen.getByTestId("slide-row-s1");
    expect(first).toHaveTextContent("1");
    expect(first).toHaveTextContent("{{warranty_days}}-day warranty");
    expect(first).toHaveTextContent(t.states.live);
    expect(first).toHaveTextContent("From 1 Dec 2026, 9:00 am · until 31 Jan 2027, 11:59 pm");
    expect(within(first).getByRole("img", { name: "A technician fixing an AC" })).toHaveAttribute("src", "/api/files/img1");
    const draft = screen.getByTestId("slide-row-s2");
    expect(draft).toHaveTextContent(t.untitled);
    expect(draft).toHaveTextContent(t.states.draft);
    expect(draft).toHaveTextContent(t.noWindow);
    expect(draft).toHaveTextContent(t.noImage);
    const third = screen.getByTestId("slide-row-s3");
    expect(third).toHaveTextContent(t.notShown);
    expect(third).toHaveTextContent("until 31 Jan 2027, 11:59 pm");
    expect(first).not.toHaveTextContent(t.notShown);
  });

  it("no slides: the empty note", () => {
    renderManager({ slides: [] });
    expect(screen.getByText(t.empty)).toBeInTheDocument();
    expect(screen.queryByRole("list")).toBeNull();
  });

  it("moving a slide saves the order at once; a refusal puts it back", async () => {
    renderManager();
    fireEvent.click(screen.getByRole("button", { name: "Move up: Diwali" }));
    expect(titles()).toEqual(["slide-row-s1", "slide-row-s3", "slide-row-s2"]);
    await flush();
    expect(actions.reorderHeroSlidesAction).toHaveBeenCalledWith(["s1", "s3", "s2"]);
    expect(screen.getByRole("status")).toHaveTextContent(t.reordered);

    actions.reorderHeroSlidesAction.mockResolvedValueOnce({ ok: false, code: "CONTENT_CHANGED" });
    fireEvent.click(screen.getByRole("button", { name: "Move down: {{warranty_days}}-day warranty" }));
    await flush();
    expect(titles()).toEqual(["slide-row-s1", "slide-row-s3", "slide-row-s2"]);
    expect(screen.getByRole("alert")).toHaveTextContent(en.errors.CONTENT_CHANGED);

    actions.reorderHeroSlidesAction.mockRejectedValueOnce(new Error("offline"));
    fireEvent.click(screen.getByRole("button", { name: "Move up: Diwali" }));
    await flush();
    expect(titles()).toEqual(["slide-row-s1", "slide-row-s3", "slide-row-s2"]);
    expect(screen.getByRole("alert")).toHaveTextContent(en.errors.generic);
  });

  it("a new slide: texts with tokens, previews in both languages, images, window, live; saved and closed", async () => {
    renderManager();
    fireEvent.click(screen.getByRole("button", { name: t.newSlide }));
    expect(within(form()).getByRole("heading")).toHaveTextContent(t.newTitle);
    expect(within(form()).queryByRole("button", { name: t.delete })).toBeNull();
    const previews = screen.getByTestId("slide-previews");
    expect(within(previews).getAllByText(t.previewEmpty)).toHaveLength(2);

    fireEvent.change(screen.getByLabelText(`${t.titleLabel} · ${t.english}`), { target: { value: "Warranty " } });
    const insert = screen.getByLabelText(`${t.insertToken} · ${t.titleLabel} · ${t.english}`);
    fireEvent.change(insert, { target: { value: "" } });
    fireEvent.change(insert, { target: { value: "warranty_days" } });
    expect(screen.getByLabelText(`${t.titleLabel} · ${t.english}`)).toHaveValue("Warranty {{warranty_days}}");
    expect(form()).toHaveTextContent(`${"Warranty {{warranty_days}}".length} / 80`);
    fireEvent.change(screen.getByLabelText(`${t.titleLabel} · ${t.hindi}`), { target: { value: "वारंटी" } });
    fireEvent.change(screen.getByLabelText(`${t.subtitle} · ${t.english}`), { target: { value: "Same day" } });
    fireEvent.change(screen.getByLabelText(`${t.cta} · ${t.english}`), { target: { value: "Book" } });
    fireEvent.change(screen.getByLabelText(`${t.cta} · ${t.hindi}`), { target: { value: "बुक" } });
    expect(previews).toHaveTextContent("Warranty 30");
    expect(previews).toHaveTextContent("Same day");
    expect(previews).toHaveTextContent("बुक");

    expect(form()).toHaveTextContent(t.desktopHint);
    expect(form()).toHaveTextContent(t.mobileHint);
    fireEvent.change(screen.getByLabelText(t.desktopImage), { target: { value: "img2" } });
    expect(form()).toHaveTextContent(t.noAlt);
    fireEvent.change(screen.getByLabelText(t.desktopImage), { target: { value: "img1" } });
    expect(form()).toHaveTextContent("Alt text: A technician fixing an AC");
    expect(form()).not.toHaveTextContent(t.noAlt);
    // The phone picture needs no alt text of its own (the picture has the desktop one).
    fireEvent.change(screen.getByLabelText(t.mobileImage), { target: { value: "img2" } });
    expect(form()).toHaveTextContent(t.mobileHint);
    expect(form()).not.toHaveTextContent(t.noAlt);
    fireEvent.change(screen.getByLabelText(t.mobileImage), { target: { value: "img1" } });
    expect(form()).toHaveTextContent("Alt text: A technician fixing an AC");
    fireEvent.change(screen.getByLabelText(t.mobileImage), { target: { value: "img2" } });
    fireEvent.change(screen.getByLabelText(t.starts), { target: { value: "2026-12-20T09:00" } });
    fireEvent.change(screen.getByLabelText(t.ends), { target: { value: "2027-01-10T21:00" } });
    fireEvent.click(screen.getByLabelText(t.liveLabel));
    expect(screen.getByText(t.liveHint)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(t.link), { target: { value: "//evil.example" } });
    expect(screen.getByLabelText(t.link)).toHaveAttribute("aria-invalid", "true");
    fireEvent.click(screen.getByRole("button", { name: t.save }));
    expect(within(form()).getByRole("alert")).toHaveTextContent(t.linkInvalid);
    expect(actions.saveHeroSlideAction).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(t.link), { target: { value: "/services/ac-repair" } });
    expect(screen.getByText(t.linkHint)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: t.save }));
    expect(screen.getByRole("button", { name: t.saving })).toBeDisabled();
    await flush();
    expect(actions.saveHeroSlideAction).toHaveBeenCalledWith({
      titleEn: "Warranty {{warranty_days}}",
      titleHi: "वारंटी",
      subtitleEn: "Same day",
      subtitleHi: "",
      ctaLabelEn: "Book",
      ctaLabelHi: "बुक",
      link: "/services/ac-repair",
      desktopAssetId: "img1",
      mobileAssetId: "img2",
      startsAt: "2026-12-20T09:00:00+05:30",
      endsAt: "2027-01-10T21:00:00+05:30",
      isPublished: true,
      loaded: null,
    });
    expect(screen.queryByTestId("slide-form")).toBeNull();
    expect(screen.getByRole("status")).toHaveTextContent(t.saved);
  });

  it("editing: filled in; the server's missing fields are listed; other refusals and network errors", async () => {
    renderManager();
    fireEvent.click(screen.getByRole("button", { name: `${t.edit}: Diwali` }));
    expect(within(form()).getByRole("heading")).toHaveTextContent(t.editTitle);
    expect(screen.getByLabelText(`${t.titleLabel} · ${t.english}`)).toHaveValue("Diwali");
    expect(screen.getByLabelText(t.link)).toHaveValue("/services/ac-repair");
    expect(screen.getByLabelText(t.ends)).toHaveValue("2027-01-31T23:59");
    expect(screen.getByLabelText(t.liveLabel)).toBeChecked();

    actions.saveHeroSlideAction.mockResolvedValueOnce({ ok: false, code: "CONTENT_INCOMPLETE", detail: "titleHi,desktopImage" });
    fireEvent.click(screen.getByRole("button", { name: t.save }));
    await flush();
    expect(actions.saveHeroSlideAction).toHaveBeenCalledWith(expect.objectContaining({ id: "s3", loaded: "2026-12-13T05:00:00.000Z", startsAt: null }));
    const problems = within(screen.getByTestId("slide-problems"));
    expect(problems.getByText(`${t.titleLabel} · ${t.hindi}`)).toBeInTheDocument();
    expect(problems.getByText(t.desktopImage)).toBeInTheDocument();

    actions.saveHeroSlideAction.mockResolvedValueOnce({ ok: false, code: "CONTENT_INCOMPLETE" });
    fireEvent.click(screen.getByRole("button", { name: t.save }));
    await flush();
    expect(screen.queryByTestId("slide-problems")).toBeNull();
    expect(within(form()).getByRole("alert")).toHaveTextContent(en.errors.CONTENT_INCOMPLETE);

    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    actions.saveHeroSlideAction.mockRejectedValueOnce(new Error("offline"));
    fireEvent.click(screen.getByRole("button", { name: t.save }));
    await flush();
    expect(within(form()).getByRole("alert")).toHaveTextContent(en.errors.network);
    online.mockRestore();

    // Cancel closes the form and drops its error.
    fireEvent.click(screen.getByRole("button", { name: t.cancel }));
    expect(screen.queryByTestId("slide-form")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("an empty slide opens blank; delete asks first, Keep backs out, Yes deletes", async () => {
    renderManager();
    fireEvent.click(screen.getByRole("button", { name: `${t.edit}: ${t.untitled}` }));
    expect(screen.getByLabelText(t.link)).toHaveValue("");
    expect(screen.getByLabelText(t.desktopImage)).toHaveValue("");
    expect(screen.getByLabelText(t.starts)).toHaveValue("");
    actions.saveHeroSlideAction.mockResolvedValueOnce({ ok: false, code: "CONTENT_INCOMPLETE", detail: "desktopImage" });
    fireEvent.click(screen.getByRole("button", { name: t.save }));
    await flush();
    expect(actions.saveHeroSlideAction).toHaveBeenCalledWith(expect.objectContaining({ id: "s2", link: "", desktopAssetId: null, mobileAssetId: null }));
    fireEvent.click(screen.getByRole("button", { name: t.delete }));
    fireEvent.click(screen.getByRole("button", { name: t.keep }));
    expect(screen.queryByRole("group", { name: t.confirmDelete })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: t.delete }));
    fireEvent.click(within(screen.getByRole("group", { name: t.confirmDelete })).getByRole("button", { name: t.deleteYes }));
    await flush();
    expect(actions.deleteHeroSlideAction).toHaveBeenCalledWith("s2");
    expect(screen.getByRole("status")).toHaveTextContent(t.deleted);
  });

  it("without publish rights the switch is off; new props replace the list", () => {
    const { rerender } = renderManager({ canPublish: false });
    fireEvent.click(screen.getByRole("button", { name: t.newSlide }));
    expect(screen.getByLabelText(t.liveLabel)).toBeDisabled();
    expect(screen.getByText(t.noPublish)).toBeInTheDocument();
    rerender(
      <HeroSlideManager slides={[slides[2]!]} media={media} values={{ en: values, hi: values }} tokens={[]} canPublish={false} locale="en" t={t} te={en.errors} />,
    );
    expect(titles()).toEqual(["slide-row-s3"]);
  });
});

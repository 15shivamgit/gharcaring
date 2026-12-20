import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import en from "@/messages/en.json";
import hi from "@/messages/hi.json";
import { HOME_SECTIONS, homeDefaults } from "@/lib/cms/home";
import { AUTOSAVE_MS, HomeEditor, problemLabel, type EditorSection } from "./home-editor";

// AC-T10 (09 §7.4): the home page editor — sections, forms, autosave, preview, publish, versions.

type Saved = { ok: true; value: { id: string; updatedAt: string } } | { ok: false; code: string };
type Done = { ok: true; value?: unknown } | { ok: false; code: string; detail?: string };
const actions = vi.hoisted(() => ({
  saveBlockDraftAction: vi.fn(async (..._args: unknown[]): Promise<Saved> => ({ ok: true, value: { id: "b", updatedAt: "2026-12-10T06:00:00.000Z" } })),
  publishBlocksAction: vi.fn(async (..._args: unknown[]): Promise<Done> => ({ ok: true, value: 2 })),
  restoreBlockVersionAction: vi.fn(async (..._args: unknown[]): Promise<Done> => ({ ok: true })),
}));
vi.mock("@/lib/actions/admin-cms", () => actions);

const t = en.admin.homeEditor;
const te = en.errors;
const defaults = homeDefaults(en, hi);
const IMG = "0193a5b2-7c1d-7e00-8000-0000000000aa";
const media = [
  { id: IMG, name: "Hero AC", width: 1600, height: 800, altEn: "Technician" },
  { id: "0193a5b2-7c1d-7e00-8000-0000000000bb", name: "No alt", width: 800, height: 800, altEn: "" },
];

function sections(): EditorSection[] {
  return HOME_SECTIONS.map((def, i) => ({
    type: def.type,
    sort: i,
    visible: def.visible,
    data: structuredClone(defaults[def.type]),
    loaded: def.type === "hero" ? "2026-12-10T05:00:00.000Z" : null,
    status: def.type === "hero" ? "live" : "default",
  }));
}

type Props = Parameters<typeof HomeEditor>[0];
const base = (): Props => ({
  initial: sections(),
  revision: "r1",
  defaults,
  media,
  versions: { hero: [{ id: "v2", when: "10 Dec, 11:00 am", note: "New headline", by: "Asha" }, { id: "v1", when: "9 Dec, 10:00 am", note: null, by: null }] },
  canPublish: true,
  libraryHref: "/en/admin/website/media",
  locale: "en",
  t,
  te,
});
const show = (props: Partial<Props> = {}) => render(<HomeEditor {...base()} {...props} />);
const click = (name: string | RegExp, scope: HTMLElement = document.body) => act(async () => void fireEvent.click(within(scope).getByRole("button", { name })));
const type = (label: string, value: string) => act(async () => void fireEvent.change(screen.getByLabelText(label), { target: { value } }));
const pick = (name: string) => act(async () => void fireEvent.click(within(list()).getByRole("button", { name: new RegExp(`^${name}`) })));
const sheet = () => screen.getByRole("dialog", { name: t.publishTitle });
const status = () => screen.getByTestId("save-state");
const list = () => screen.getByTestId("home-sections");
const order = () => within(list()).getAllByRole("listitem").map((li) => li.getAttribute("data-type"));
const form = () => screen.getByTestId("section-form");
const lastSave = () => actions.saveBlockDraftAction.mock.calls.at(-1)![0] as { type: string; content: { sort: number; visible: boolean; data: Record<string, unknown> }; loaded: string | null };

beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.removeAttribute("open");
    this.dispatchEvent(new Event("close"));
  };
});

beforeEach(() => {
  vi.clearAllMocks();
  Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
});
afterEach(() => vi.useRealTimers());

describe("problemLabel", () => {
  it("names the section and field, list items by number, and the image", () => {
    expect(problemLabel("hero.title", t)).toBe("Hero: Headline, line 1");
    expect(problemLabel("hero.accent", t)).toBe("Hero: Headline, line 2");
    expect(problemLabel("how_it_works.steps.2.body", t)).toBe("How it works: Step 3 · Text");
    expect(problemLabel("trust_badges.items.0.label", t)).toBe("Trust badges: Badge 1 · Text");
    expect(problemLabel("hero.image", t)).toBe(`Hero: ${t.fields.imageAlt}`);
    expect(problemLabel("mystery.thing", t)).toBe("mystery: thing");
  });
});

describe("sections list", () => {
  it("lists every section with its state; the first is open with both languages", () => {
    show();
    expect(order()).toEqual(HOME_SECTIONS.map((d) => d.type));
    expect(within(list()).getAllByRole("listitem")[0]).toHaveTextContent(`${t.sections.hero}${t.status.live}`);
    expect(within(list()).getAllByRole("listitem")[1]).toHaveTextContent(t.status.default);
    expect(screen.getByLabelText("Headline, line 1 (English)")).toHaveValue(en.home.heroTitle);
    expect(screen.getByLabelText("Headline, line 1 (Hindi)")).toHaveValue(hi.home.heroTitle);
    expect(screen.getByRole("button", { name: `Move ${t.sections.hero} up` })).toBeDisabled();
    expect(screen.getByRole("button", { name: `Move ${t.sections.install_cta} down` })).toBeDisabled();
    // Every section is shown by default (the app card too, since the "trust & technician first" layout).
    expect(screen.getByRole("button", { name: `Show ${t.sections.install_cta} on the page` })).toHaveAttribute("aria-pressed", "true");
    expect(status()).toBeEmptyDOMElement();
  });

  it("arrows and drag reorder; only moved sections are saved, with their new place", async () => {
    show();
    await click(`Move ${t.sections.trust_badges} up`);
    expect(order().slice(0, 2)).toEqual(["trust_badges", "hero"]);
    expect(status()).toHaveTextContent(t.unsaved);
    await click(`Move ${t.sections.trust_badges} down`);
    expect(order().slice(0, 2)).toEqual(["hero", "trust_badges"]);
    const items = () => within(list()).getAllByRole("listitem");
    fireEvent.dragStart(items()[0]!);
    fireEvent.dragOver(items()[2]!);
    await act(async () => void fireEvent.drop(items()[2]!));
    expect(order().slice(0, 3)).toEqual(["trust_badges", "featured_services", "hero"]);
    // A drop without a drag, and a drop on itself, change nothing.
    await act(async () => void fireEvent.drop(items()[1]!));
    fireEvent.dragStart(items()[1]!);
    await act(async () => void fireEvent.drop(items()[1]!));
    expect(order().slice(0, 3)).toEqual(["trust_badges", "featured_services", "hero"]);
    await click(t.saveNow);
    const saved = actions.saveBlockDraftAction.mock.calls.map((c) => c[0] as { type: string; content: { sort: number } });
    expect(saved.map((s) => [s.type, s.content.sort]).sort()).toEqual([
      ["featured_services", 1],
      ["hero", 2],
      ["trust_badges", 0],
    ]);
    expect(status()).toHaveTextContent(/^Saved /);
  });

  it("shows or hides a section", async () => {
    show();
    await click(`Show ${t.sections.install_cta} on the page`);
    expect(screen.getByRole("button", { name: `Show ${t.sections.install_cta} on the page` })).toHaveAttribute("aria-pressed", "false");
    await click(t.saveNow);
    expect(lastSave()).toMatchObject({ type: "install_cta", content: { visible: false }, loaded: null });
    await click(`Show ${t.sections.install_cta} on the page`);
    expect(screen.getByRole("button", { name: `Show ${t.sections.install_cta} on the page` })).toHaveAttribute("aria-pressed", "true");
  });
});

describe("section form", () => {
  it("hints a missing language or an empty pair; Back to default refills", async () => {
    show();
    await type("Headline, line 1 (Hindi)", "");
    expect(form()).toHaveTextContent(t.missingHindi);
    expect(form()).toHaveTextContent(t.missingSummary);
    await type("Headline, line 1 (English)", "");
    expect(form()).toHaveTextContent(t.usesDefault);
    await type("Headline, line 1 (Hindi)", "नया");
    expect(form()).toHaveTextContent(t.missingEnglish);
    await click(t.backToDefault);
    expect(screen.getByLabelText("Headline, line 1 (English)")).toHaveValue(en.home.heroTitle);
    expect(form()).not.toHaveTextContent(t.missingSummary);
  });

  it("picks the hero image from the library (thumbnail, missing alt warning) or none", async () => {
    show();
    const picker = screen.getByLabelText(t.fields.image);
    await act(async () => void fireEvent.change(picker, { target: { value: IMG } }));
    expect(within(form()).getByRole("img", { name: "Technician" })).toHaveAttribute("height", "48");
    expect(form()).not.toHaveTextContent(t.imageNoAlt);
    await act(async () => void fireEvent.change(picker, { target: { value: media[1]!.id } }));
    expect(form()).toHaveTextContent(t.imageNoAlt);
    await act(async () => void fireEvent.change(picker, { target: { value: "" } }));
    expect(within(form()).queryByRole("img")).toBeNull();
    expect(within(form()).getByRole("link", { name: t.openLibrary })).toHaveAttribute("href", "/en/admin/website/media");
  });

  it("trust badges: icon, texts, remove down to one, add up to four", async () => {
    show();
    await pick(t.sections.trust_badges);
    expect(screen.queryByRole("button", { name: t.addItem })).toBeNull(); // already four
    await act(async () => void fireEvent.change(screen.getByLabelText("Badge 1 · Icon"), { target: { value: "clock" } }));
    await type("Badge 1 · Text (English)", "Same-day visit");
    for (const n of [4, 3, 2]) await click(`Remove Badge ${n}`);
    expect(screen.queryByRole("button", { name: "Remove Badge 1" })).toBeNull();
    await click(t.addItem);
    expect(screen.getByLabelText("Badge 2 · Text (English)")).toHaveValue("");
    await click(t.saveNow);
    expect(lastSave().content.data.items).toEqual([
      { icon: "clock", labelEn: "Same-day visit", labelHi: hi.home.trust.verified },
      { icon: "calendar-check", labelEn: "", labelHi: "" },
    ]);
  });

  it("a draft without some keys shows them empty", () => {
    const initial = sections();
    initial[0]!.data = { titleEn: "Only English" };
    show({ initial });
    expect(screen.getByLabelText("Headline, line 1 (Hindi)")).toHaveValue("");
    expect(screen.getByLabelText("Small heading (English)")).toHaveValue("");
    expect(screen.getByLabelText(t.fields.image)).toHaveValue("");
  });

  it("auto sections only edit their headings; steps are a fixed four", async () => {
    show();
    await pick(t.sections.featured_services);
    expect(form()).toHaveTextContent(t.autoNotes.featured_services);
    await pick(t.sections.how_it_works);
    expect(screen.getByLabelText("Step 4 · Text (Hindi)")).toHaveValue(hi.home.steps.done.body);
    expect(screen.queryByRole("button", { name: t.addItem })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Remove Step/ })).toBeNull();
  });
});

describe("autosave", () => {
  it("saves 10 s after the last change with the loaded time, then uses the new one", async () => {
    vi.useFakeTimers();
    show();
    await type("Headline, line 1 (English)", "Repairs made easy, today.");
    await act(() => vi.advanceTimersByTimeAsync(AUTOSAVE_MS - 1));
    expect(actions.saveBlockDraftAction).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(lastSave()).toMatchObject({ type: "hero", loaded: "2026-12-10T05:00:00.000Z", content: { sort: 0, visible: true } });
    expect(lastSave().content.data.titleEn).toBe("Repairs made easy, today.");
    expect(status()).toHaveTextContent(/^Saved /);
    expect(within(list()).getAllByRole("listitem")[0]).toHaveTextContent(t.status.changed);
    await type("Headline, line 1 (Hindi)", "रिपेयर अब आसान, आज।");
    await act(() => vi.advanceTimersByTimeAsync(AUTOSAVE_MS));
    expect(lastSave().loaded).toBe("2026-12-10T06:00:00.000Z");
  });

  it("a change made while saving stays pending; a second save waits for the first", async () => {
    let finish: (r: Saved) => void = () => {};
    actions.saveBlockDraftAction.mockImplementationOnce(() => new Promise<Saved>((resolve) => (finish = resolve)));
    show({ locale: "hi" });
    await type("Headline, line 1 (English)", "One");
    await click(t.saveNow);
    expect(status()).toHaveTextContent(t.saving);
    await type("Headline, line 1 (English)", "Two");
    await act(async () => finish({ ok: true, value: { id: "b", updatedAt: "2026-12-10T06:00:00.000Z" } }));
    expect(status()).toHaveTextContent(t.unsaved);
    await click(t.saveNow);
    expect(actions.saveBlockDraftAction).toHaveBeenCalledTimes(2);
    expect(lastSave().content.data.titleEn).toBe("Two");
    expect(status()).toHaveTextContent(/^Saved /);
    // Nothing pending: Save draft does nothing.
    await click(t.saveNow);
    expect(actions.saveBlockDraftAction).toHaveBeenCalledTimes(2);
  });

  it("Preview during a save waits for it, then saves the rest and opens", async () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    let finish: (r: Saved) => void = () => {};
    actions.saveBlockDraftAction.mockImplementationOnce(() => new Promise<Saved>((resolve) => (finish = resolve)));
    show();
    await type("Headline, line 1 (English)", "One");
    await click(t.saveNow);
    await type("Headline, line 1 (English)", "Two");
    await act(async () => void fireEvent.click(screen.getByRole("link", { name: t.previewHi })));
    expect(actions.saveBlockDraftAction).toHaveBeenCalledTimes(1);
    await act(async () => finish({ ok: true, value: { id: "b", updatedAt: "2026-12-10T06:00:00.000Z" } }));
    expect(actions.saveBlockDraftAction).toHaveBeenCalledTimes(2);
    expect(lastSave().content.data.titleEn).toBe("Two");
    expect(open).toHaveBeenCalledWith(expect.stringMatching(/path=\/hi$/), "_blank", "noopener");
  });

  it("someone else's save, a refusal or a failed request shows as an alert", async () => {
    show();
    actions.saveBlockDraftAction.mockResolvedValueOnce({ ok: false, code: "CONTENT_CHANGED" });
    await type("Headline, line 1 (English)", "X");
    await click(t.saveNow);
    expect(screen.getByRole("alert")).toHaveTextContent(te.CONTENT_CHANGED);
    actions.saveBlockDraftAction.mockRejectedValueOnce(new Error("down"));
    await click(t.saveNow);
    expect(screen.getByRole("alert")).toHaveTextContent(te.generic);
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
    actions.saveBlockDraftAction.mockRejectedValueOnce(new Error("down"));
    await click(t.saveNow);
    expect(screen.getByRole("alert")).toHaveTextContent(te.network);
  });
});

describe("preview", () => {
  it("opens the page with drafts; pending changes are saved first", async () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    show();
    const english = screen.getByRole("link", { name: t.previewEn });
    expect(english).toHaveAttribute("href", "/api/cms/preview?path=/en");
    expect(english).toHaveAttribute("target", "_blank");
    expect(screen.getByRole("link", { name: t.previewHi })).toHaveAttribute("href", "/api/cms/preview?path=/hi");
    await act(async () => void fireEvent.click(english));
    expect(open).not.toHaveBeenCalled(); // nothing pending: the link opens by itself
    await type("Headline, line 1 (English)", "Draft");
    await act(async () => void fireEvent.click(english));
    expect(actions.saveBlockDraftAction).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledWith(expect.stringMatching(/\/api\/cms\/preview\?path=\/en$/), "_blank", "noopener");
    actions.saveBlockDraftAction.mockResolvedValueOnce({ ok: false, code: "CONTENT_CHANGED" });
    await type("Headline, line 1 (English)", "Draft 2");
    await act(async () => void fireEvent.click(english));
    expect(open).toHaveBeenCalledTimes(1);
  });
});

describe("publish", () => {
  it("without publish rights: drafts only", () => {
    show({ canPublish: false });
    expect(screen.queryByRole("button", { name: t.publish })).toBeNull();
    expect(screen.getByText(t.noPublish)).toBeInTheDocument();
  });

  it("saves pending changes, then publishes with the note; nothing to publish says so", async () => {
    show();
    await type("Headline, line 1 (English)", "Fresh");
    await click(t.publish);
    fireEvent.change(within(sheet()).getByLabelText(t.note), { target: { value: "Winter headline" } });
    await click(t.confirmPublish, sheet());
    expect(actions.saveBlockDraftAction).toHaveBeenCalledTimes(1);
    expect(actions.publishBlocksAction).toHaveBeenCalledWith("home", "Winter headline");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByText(t.published)).toBeInTheDocument();
    actions.publishBlocksAction.mockResolvedValueOnce({ ok: true, value: 0 });
    await click(t.publish);
    await click(t.confirmPublish, sheet());
    expect(actions.publishBlocksAction).toHaveBeenLastCalledWith("home", "");
    expect(screen.getByText(t.nothingToPublish)).toBeInTheDocument();
  });

  it("incomplete content lists the fields; other refusals and failures show in the sheet", async () => {
    show();
    await click(t.publish);
    actions.publishBlocksAction.mockResolvedValueOnce({ ok: false, code: "CONTENT_INCOMPLETE", detail: "hero.title,how_it_works.steps.0.body" });
    await click(t.confirmPublish, sheet());
    expect(within(sheet()).getByRole("alert")).toHaveTextContent(t.incomplete);
    expect(within(sheet()).getByTestId("publish-problems")).toHaveTextContent("Hero: Headline, line 1How it works: Step 1 · Text");
    actions.publishBlocksAction.mockResolvedValueOnce({ ok: false, code: "CONTENT_INCOMPLETE" });
    await click(t.confirmPublish, sheet());
    expect(within(sheet()).getByRole("alert")).toHaveTextContent(te.CONTENT_INCOMPLETE);
    actions.publishBlocksAction.mockResolvedValueOnce({ ok: false, code: "FORBIDDEN" });
    await click(t.confirmPublish, sheet());
    expect(within(sheet()).getByRole("alert")).toHaveTextContent(te.FORBIDDEN);
    actions.publishBlocksAction.mockRejectedValueOnce(new Error("down"));
    await click(t.confirmPublish, sheet());
    expect(within(sheet()).getByRole("alert")).toHaveTextContent(te.generic);
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
    actions.publishBlocksAction.mockRejectedValueOnce(new Error("down"));
    await click(t.confirmPublish, sheet());
    expect(within(sheet()).getByRole("alert")).toHaveTextContent(te.network);
    // A failed save stops the publish.
    await click(t.cancel, sheet());
    await type("Headline, line 1 (English)", "X");
    actions.saveBlockDraftAction.mockResolvedValueOnce({ ok: false, code: "CONTENT_CHANGED" });
    await click(t.publish);
    await click(t.confirmPublish, sheet());
    expect(actions.publishBlocksAction).toHaveBeenCalledTimes(5);
    await click(t.close, sheet());
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("the fields to fix stay listed after the sheet is closed", async () => {
    show();
    actions.publishBlocksAction.mockResolvedValueOnce({ ok: false, code: "CONTENT_INCOMPLETE", detail: "hero.image" });
    await click(t.publish);
    await click(t.confirmPublish, sheet());
    await act(async () => void fireEvent.click(sheet()));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByTestId("publish-problems")).toHaveTextContent(`Hero: ${t.fields.imageAlt}`);
  });

  it("a spinner while it publishes", async () => {
    let finish: (r: Done) => void = () => {};
    actions.publishBlocksAction.mockImplementationOnce(() => new Promise<Done>((resolve) => (finish = resolve)));
    show();
    await click(t.publish);
    await click(t.confirmPublish);
    expect(screen.getByRole("button", { name: t.confirmPublish })).toBeDisabled();
    await act(async () => finish({ ok: true, value: 1 }));
  });
});

describe("versions", () => {
  it("lists published versions (live first) and restores one as a draft", async () => {
    show();
    const versions = screen.getByTestId("section-versions");
    expect(versions).toHaveTextContent(`10 Dec, 11:00 am${t.liveVersion}by AshaNew headline`);
    await click(`${t.restore}: 9 Dec, 10:00 am`, versions);
    expect(actions.restoreBlockVersionAction).toHaveBeenCalledWith("v1");
    expect(screen.getByText(t.restored)).toBeInTheDocument();
    actions.restoreBlockVersionAction.mockResolvedValueOnce({ ok: false, code: "NOT_FOUND" });
    await click(`${t.restore}: 9 Dec, 10:00 am`, versions);
    expect(screen.getByRole("alert")).toHaveTextContent(te.NOT_FOUND);
    actions.restoreBlockVersionAction.mockRejectedValueOnce(new Error("down"));
    await click(`${t.restore}: 9 Dec, 10:00 am`, versions);
    expect(screen.getByRole("alert")).toHaveTextContent(te.generic);
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
    actions.restoreBlockVersionAction.mockRejectedValueOnce(new Error("down"));
    await click(`${t.restore}: 9 Dec, 10:00 am`, versions);
    expect(screen.getByRole("alert")).toHaveTextContent(te.network);
    // A failed save stops the restore.
    await type("Headline, line 1 (English)", "X");
    actions.saveBlockDraftAction.mockResolvedValueOnce({ ok: false, code: "CONTENT_CHANGED" });
    await click(`${t.restore}: 9 Dec, 10:00 am`, versions);
    expect(actions.restoreBlockVersionAction).toHaveBeenCalledTimes(4);
    await pick(t.sections.trust_badges);
    expect(screen.getByTestId("section-versions")).toHaveTextContent(t.noVersions);
  });

  it("new drafts from the server (after publish or restore) replace the editor's", async () => {
    const view = show();
    await type("Headline, line 1 (English)", "Local edit");
    const next = sections();
    next[0]!.data = { ...next[0]!.data, titleEn: "From the server" };
    view.rerender(<HomeEditor {...base()} initial={next} revision="r2" />);
    expect(screen.getByLabelText("Headline, line 1 (English)")).toHaveValue("From the server");
    expect(status()).toBeEmptyDOMElement();
  });
});

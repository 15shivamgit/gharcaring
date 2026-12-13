import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import en from "@/messages/en.json";
import { AUTOSAVE_MS, fieldLabel, PageEditor, scheduleIso, type EditorDraft } from "./page-editor";

// AC-T11 (09 §7.3): the page editor — fields, autosave, preview, publish / schedule, versions.

type Saved = { ok: true; value: { id: string; updatedAt: string } } | { ok: false; code: string };
type Done = { ok: true; value?: unknown } | { ok: false; code: string; detail?: string };
const actions = vi.hoisted(() => ({
  savePageDraftAction: vi.fn(async (..._args: unknown[]): Promise<Saved> => ({ ok: true, value: { id: "p", updatedAt: "2026-12-13T06:00:00.000Z" } })),
  publishPageAction: vi.fn(async (..._args: unknown[]): Promise<Done> => ({ ok: true, value: 1 })),
  schedulePageAction: vi.fn(async (..._args: unknown[]): Promise<Done> => ({ ok: true, value: "2026-12-20T03:30:00.000Z" })),
  unschedulePageAction: vi.fn(async (..._args: unknown[]): Promise<Done> => ({ ok: true })),
  restorePageVersionAction: vi.fn(async (..._args: unknown[]): Promise<Done> => ({ ok: true })),
}));
vi.mock("@/lib/actions/admin-cms", () => actions);

const t = en.admin.pageEditor;
const te = en.errors;
const draft: EditorDraft = {
  titleEn: "Privacy Policy",
  titleHi: "प्राइवेसी पॉलिसी",
  bodyEn: "We keep your data safe.",
  bodyHi: "हम आपका डेटा सुरक्षित रखते हैं।",
  seoTitleEn: "",
  seoTitleHi: "",
  seoDescriptionEn: "",
  seoDescriptionHi: "",
};

type Props = Parameters<typeof PageEditor>[0];
const base = (): Props => ({
  slug: "privacy",
  fixed: true,
  initialType: "legal",
  initial: draft,
  loaded: "2026-12-13T05:00:00.000Z",
  status: "live",
  revision: "r1",
  schedule: null,
  versions: [
    {
      id: "v2",
      when: "13 Dec, 10:30 am",
      note: "Clearer wording",
      by: "Asha",
      reconsent: true,
      changes: [{ field: "bodyEn", lines: [{ op: "same", text: "Intro" }, { op: "del", text: "Old rule" }, { op: "add", text: "New rule" }, { op: "same", text: "" }] }],
    },
    { id: "v1", when: "12 Dec, 9:00 am", note: null, by: null, reconsent: false, changes: [] },
  ],
  canPublish: true,
  previewHrefs: { en: "/api/cms/preview?path=/en/privacy", hi: "/api/cms/preview?path=/hi/privacy" },
  locale: "en",
  t,
  te,
});
const show = (props: Partial<Props> = {}) => render(<PageEditor {...base()} {...props} />);
const click = (name: string | RegExp, scope: HTMLElement = document.body) => act(async () => void fireEvent.click(within(scope).getByRole("button", { name })));
const lang = (l: "en" | "hi") => screen.getByTestId(`page-${l}`);
const type = (l: "en" | "hi", label: string, value: string) =>
  act(async () => void fireEvent.change(within(lang(l)).getByLabelText(label), { target: { value } }));
const status = () => screen.getByTestId("save-state");
const panel = () => screen.getByTestId("publish-panel");
const lastSave = () => actions.savePageDraftAction.mock.calls.at(-1)![0] as { slug: string; type: string; content: EditorDraft; loaded: string | null };

beforeEach(() => {
  vi.clearAllMocks();
  Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
});
afterEach(() => vi.useRealTimers());

describe("helpers", () => {
  it("scheduleIso reads the picker as India time and wants the future", () => {
    const now = Date.parse("2026-12-13T05:00:00Z");
    expect(scheduleIso("2026-12-14T09:00", now)).toBe("2026-12-14T09:00:00+05:30");
    expect(scheduleIso("2026-12-13T10:00", now)).toBeNull(); // 04:30 UTC: already past
    expect(scheduleIso("", now)).toBeNull();
    expect(scheduleIso("tomorrow", now)).toBeNull();
  });

  it("fieldLabel names the field and language", () => {
    expect(fieldLabel("bodyHi", t)).toBe(`${t.fields.body} · ${t.hindi}`);
    expect(fieldLabel("seoTitleEn", t)).toBe(`${t.fields.seoTitle} · ${t.english}`);
    expect(fieldLabel("oddEn", t)).toBe(`oddEn · ${t.english}`);
  });
});

describe("fields", () => {
  it("a fixed page keeps its type; a custom page can change it", async () => {
    const { unmount } = show();
    expect(screen.getByText(`${t.types.legal} · built in, the type can't change.`)).toBeInTheDocument();
    expect(screen.queryByLabelText(t.type)).toBeNull();
    expect(screen.getByTestId("page-status")).toHaveTextContent(t.status.live);
    unmount();
    show({ slug: "careers", fixed: false, initialType: "info", status: "default", loaded: null });
    expect(screen.getByTestId("page-status")).toHaveTextContent(t.status.default);
    expect(screen.queryByLabelText(t.reconsent, { exact: false })).toBeNull();
    await act(async () => void fireEvent.change(screen.getByLabelText(t.type), { target: { value: "legal" } }));
    expect(status()).toHaveTextContent(t.unsaved);
    expect(screen.getByText(t.reconsent)).toBeInTheDocument();
    await click(t.saveNow);
    expect(lastSave()).toMatchObject({ slug: "careers", type: "legal", loaded: null });
  });

  it("search texts count their characters and warn past the limit", async () => {
    show();
    await type("hi", t.fields.seoTitle, "x".repeat(61));
    const field = within(lang("hi")).getByLabelText(t.fields.seoTitle);
    expect(field).toHaveAttribute("aria-invalid", "true");
    expect(within(lang("hi")).getByText("61 / 60")).toHaveClass("text-red-600");
    await type("en", t.fields.seoDescription, "Short");
    expect(within(lang("en")).getByText("5 / 160")).toHaveClass("text-ink-muted");
  });
});

describe("autosave", () => {
  it("saves 10 s after the last change with the loaded time, then uses the new one", async () => {
    vi.useFakeTimers();
    show();
    await type("en", t.fields.title, "Privacy notice");
    await act(() => vi.advanceTimersByTimeAsync(AUTOSAVE_MS - 1));
    expect(actions.savePageDraftAction).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(lastSave()).toMatchObject({ slug: "privacy", type: "legal", loaded: "2026-12-13T05:00:00.000Z" });
    expect(lastSave().content.titleEn).toBe("Privacy notice");
    expect(status()).toHaveTextContent(/^Saved /);
    expect(screen.getByTestId("page-status")).toHaveTextContent(t.status.changed);
    await type("hi", t.fields.body, "नया टेक्स्ट");
    await act(() => vi.advanceTimersByTimeAsync(AUTOSAVE_MS));
    expect(lastSave().loaded).toBe("2026-12-13T06:00:00.000Z");
    expect(lastSave().content.bodyHi).toBe("नया टेक्स्ट");
  });

  it("a change made while saving stays pending; a second save waits for the first", async () => {
    let finish: (r: Saved) => void = () => {};
    actions.savePageDraftAction.mockImplementationOnce(() => new Promise<Saved>((resolve) => (finish = resolve)));
    show({ locale: "hi" });
    await type("en", t.fields.title, "One");
    await click(t.saveNow);
    expect(status()).toHaveTextContent(t.saving);
    await type("en", t.fields.title, "Two");
    await act(async () => finish({ ok: true, value: { id: "p", updatedAt: "2026-12-13T06:00:00.000Z" } }));
    expect(status()).toHaveTextContent(t.unsaved);
    await click(t.saveNow);
    expect(actions.savePageDraftAction).toHaveBeenCalledTimes(2);
    expect(lastSave().content.titleEn).toBe("Two");
    await click(t.saveNow); // nothing pending
    expect(actions.savePageDraftAction).toHaveBeenCalledTimes(2);
  });

  it("publishing during a save waits for it, then saves the newer change first", async () => {
    let finish: (r: Saved) => void = () => {};
    actions.savePageDraftAction.mockImplementationOnce(() => new Promise<Saved>((resolve) => (finish = resolve)));
    show();
    await type("en", t.fields.title, "One");
    await click(t.saveNow);
    await type("en", t.fields.title, "Two");
    await click(t.publish, panel());
    expect(actions.publishPageAction).not.toHaveBeenCalled();
    await act(async () => finish({ ok: true, value: { id: "p", updatedAt: "2026-12-13T06:00:00.000Z" } }));
    expect(actions.savePageDraftAction).toHaveBeenCalledTimes(2);
    expect(lastSave()).toMatchObject({ content: { titleEn: "Two" }, loaded: "2026-12-13T06:00:00.000Z" });
    expect(actions.publishPageAction).toHaveBeenCalledWith("privacy", "", false);
  });

  it("someone else's save, a refusal or a failed request shows as an alert", async () => {
    show();
    actions.savePageDraftAction.mockResolvedValueOnce({ ok: false, code: "CONTENT_CHANGED" });
    await type("en", t.fields.title, "X");
    await click(t.saveNow);
    expect(screen.getByRole("alert")).toHaveTextContent(te.CONTENT_CHANGED);
    actions.savePageDraftAction.mockRejectedValueOnce(new Error("down"));
    await click(t.saveNow);
    expect(screen.getByRole("alert")).toHaveTextContent(te.generic);
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
    actions.savePageDraftAction.mockRejectedValueOnce(new Error("down"));
    await click(t.saveNow);
    expect(screen.getByRole("alert")).toHaveTextContent(te.network);
  });

  it("a new revision from the server replaces the draft", async () => {
    const { rerender } = show();
    await type("en", t.fields.title, "Unsaved");
    rerender(<PageEditor {...base()} revision="r2" initial={{ ...draft, titleEn: "From server" }} status="changed" />);
    expect(within(lang("en")).getByLabelText(t.fields.title)).toHaveValue("From server");
    expect(status()).toBeEmptyDOMElement();
  });
});

describe("preview", () => {
  it("opens the page with drafts; pending changes are saved first", async () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    show();
    const hindi = screen.getByRole("link", { name: t.previewHi });
    expect(hindi).toHaveAttribute("href", "/api/cms/preview?path=/hi/privacy");
    await act(async () => void fireEvent.click(hindi));
    expect(open).not.toHaveBeenCalled();
    await type("hi", t.fields.title, "मसौदा");
    await act(async () => void fireEvent.click(hindi));
    expect(open).toHaveBeenCalledWith(expect.stringMatching(/path=\/hi\/privacy$/), "_blank", "noopener");
    actions.savePageDraftAction.mockResolvedValueOnce({ ok: false, code: "CONTENT_CHANGED" });
    await type("hi", t.fields.title, "मसौदा 2");
    await act(async () => void fireEvent.click(screen.getByRole("link", { name: t.previewEn })));
    expect(open).toHaveBeenCalledTimes(1);
  });
});

describe("publish", () => {
  it("without publish rights: no panel", () => {
    show({ canPublish: false });
    expect(screen.queryByTestId("publish-panel")).toBeNull();
  });

  it("publishes now with the note and the re-consent choice, after saving", async () => {
    show();
    await type("en", t.fields.title, "Privacy v2");
    await act(async () => void fireEvent.change(within(panel()).getByLabelText(t.note), { target: { value: "v2" } }));
    expect(within(panel()).getByText(t.reconsentHint)).toBeInTheDocument();
    await act(async () => void fireEvent.click(within(panel()).getByRole("checkbox")));
    await click(t.publish, panel());
    expect(actions.savePageDraftAction).toHaveBeenCalledTimes(1);
    expect(actions.publishPageAction).toHaveBeenCalledWith("privacy", "v2", true);
    expect(screen.getByText(t.published)).toBeInTheDocument();
    expect(within(panel()).getByLabelText(t.note)).toHaveValue("");
    expect(within(panel()).getByRole("checkbox")).not.toBeChecked();
    actions.publishPageAction.mockResolvedValueOnce({ ok: true, value: 0 });
    await click(t.publish, panel());
    expect(actions.publishPageAction).toHaveBeenLastCalledWith("privacy", "", false);
    expect(screen.getByText(t.nothingToPublish)).toBeInTheDocument();
  });

  it("partner terms: only partners are asked", () => {
    show({ slug: "partner-terms" });
    expect(within(panel()).getByText(t.reconsentPartners)).toBeInTheDocument();
  });

  it("lists the fields to fill; other refusals and failures as messages; nothing when the save fails", async () => {
    show();
    actions.publishPageAction.mockResolvedValueOnce({ ok: false, code: "CONTENT_INCOMPLETE", detail: "titleHi,bodyHi" });
    await click(t.publish, panel());
    expect(screen.getByText(t.incomplete)).toBeInTheDocument();
    expect(screen.getByTestId("incomplete-fields")).toHaveTextContent(`${t.fields.title} · ${t.hindi}${t.fields.body} · ${t.hindi}`);
    actions.publishPageAction.mockResolvedValueOnce({ ok: false, code: "CONTENT_INCOMPLETE" });
    await click(t.publish, panel());
    expect(screen.getByText(te.CONTENT_INCOMPLETE)).toBeInTheDocument();
    actions.publishPageAction.mockResolvedValueOnce({ ok: false, code: "FORBIDDEN" });
    await click(t.publish, panel());
    expect(screen.getByText(te.FORBIDDEN)).toBeInTheDocument();
    actions.publishPageAction.mockRejectedValueOnce(new Error("down"));
    await click(t.publish, panel());
    expect(screen.getByText(te.generic)).toBeInTheDocument();
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
    actions.publishPageAction.mockRejectedValueOnce(new Error("down"));
    await click(t.publish, panel());
    expect(screen.getByText(te.network)).toBeInTheDocument();
    Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
    actions.savePageDraftAction.mockResolvedValueOnce({ ok: false, code: "CONTENT_CHANGED" });
    await type("en", t.fields.title, "X");
    const calls = actions.publishPageAction.mock.calls.length;
    await click(t.publish, panel());
    expect(actions.publishPageAction).toHaveBeenCalledTimes(calls);
  });

  it("schedules at an India time in the future; a past or empty time is refused here", async () => {
    vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-12-13T05:00:00Z"));
    show({ slug: "careers", fixed: false, initialType: "info" });
    await act(async () => void fireEvent.click(within(panel()).getByLabelText(t.publishLater)));
    await click(t.schedule, panel());
    expect(screen.getByText(t.pickFuture)).toBeInTheDocument();
    await act(async () => void fireEvent.change(within(panel()).getByLabelText(t.atLabel), { target: { value: "2026-12-20T09:00" } }));
    await click(t.schedule, panel());
    expect(actions.schedulePageAction).toHaveBeenCalledWith({ slug: "careers", at: "2026-12-20T09:00:00+05:30", note: "", reconsent: false });
    expect(screen.getByText(t.scheduledDone)).toBeInTheDocument();
    // Back to "Now" after a schedule.
    expect(within(panel()).getByLabelText(t.publishNow)).toBeChecked();
    await act(async () => void fireEvent.click(within(panel()).getByLabelText(t.publishLater)));
    await act(async () => void fireEvent.click(within(panel()).getByLabelText(t.publishNow)));
    expect(within(panel()).queryByLabelText(t.atLabel)).toBeNull();
  });

  it("a legal page's schedule carries the re-consent choice", async () => {
    vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-12-13T05:00:00Z"));
    show();
    await act(async () => void fireEvent.click(within(panel()).getByLabelText(t.publishLater)));
    await act(async () => void fireEvent.change(within(panel()).getByLabelText(t.atLabel), { target: { value: "2026-12-14T00:00" } }));
    await act(async () => void fireEvent.click(within(panel()).getByRole("checkbox")));
    await click(t.schedule, panel());
    expect(actions.schedulePageAction).toHaveBeenCalledWith({ slug: "privacy", at: "2026-12-14T00:00:00+05:30", note: "", reconsent: true });
  });

  it("a schedule shows who set it and can be cancelled", async () => {
    const { unmount } = show({ schedule: { when: "20 Dec, 9:00 am", by: "Asha", note: "v3", reconsent: true } });
    expect(screen.getByTestId("page-status")).toHaveTextContent("Scheduled 20 Dec, 9:00 am");
    expect(screen.getByTestId("page-schedule")).toHaveTextContent(`Goes live 20 Dec, 9:00 am · set by Asha · ${t.reconsentShort}`);
    await click(t.unschedule);
    expect(actions.unschedulePageAction).toHaveBeenCalledWith("privacy");
    expect(screen.getByText(t.unscheduled)).toBeInTheDocument();
    unmount();
    show({ schedule: { when: "20 Dec, 9:00 am", by: null, note: null, reconsent: false } });
    expect(screen.getByTestId("page-schedule")).toHaveTextContent("set by —");
  });
});

describe("versions", () => {
  it("each version's changes and Restore as draft", async () => {
    show();
    const versions = screen.getByTestId("page-versions");
    expect(versions).toHaveTextContent("13 Dec, 10:30 am · Asha");
    expect(versions).toHaveTextContent(t.reconsentShort);
    expect(versions).toHaveTextContent("12 Dec, 9:00 am · —");
    const [first, second] = within(versions).getAllByRole("button", { name: t.changes });
    await act(async () => void fireEvent.click(first!));
    expect(first).toHaveAttribute("aria-expanded", "true");
    const diff = screen.getByTestId("version-changes");
    expect(diff).toHaveTextContent(`${t.fields.body} · ${t.english}`);
    expect(within(diff).getByText(/New rule/).className).toContain("text-green-700");
    expect(within(diff).getByText(/Old rule/).className).toContain("line-through");
    await act(async () => void fireEvent.click(second!));
    expect(screen.getByText(t.noChanges)).toBeInTheDocument();
    await act(async () => void fireEvent.click(second!));
    expect(screen.queryByText(t.noChanges)).toBeNull();
    await click(t.restore, within(versions).getAllByRole("listitem")[1]!);
    expect(actions.restorePageVersionAction).toHaveBeenCalledWith("v1");
    expect(screen.getByText(t.restored)).toBeInTheDocument();
  });

  it("none yet", () => {
    show({ versions: [], status: "default", loaded: null });
    expect(screen.getByText(t.noVersions)).toBeInTheDocument();
  });
});

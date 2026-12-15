import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import en from "@/messages/en.json";
import type { TokenValues } from "@/lib/cms/tokens";
import type { Announcement } from "@/lib/cms/announcement";
import { AnnouncementEditor, announcementFieldLabel } from "./announcement-editor";

// AC-T22 (09 §7.13): Website → Banners → Announcement bar.

type Result = { ok: true; value?: unknown } | { ok: false; code: string; detail?: string };
const actions = vi.hoisted(() => ({ saveAnnouncementAction: vi.fn(async (..._a: unknown[]): Promise<Result> => ({ ok: true, value: {} })) }));
vi.mock("@/lib/actions/admin-promos", () => actions);

const t = en.admin.announcement;
const values: TokenValues = {
  tokens: { support_phone: "+91 98765 43210", cities_served: "Begusarai", inspection_fee_from: null },
  conditions: {},
  labels: { support_phone: "Support phone", cities_served: "Cities served", inspection_fee_from: "Lowest inspection fee" },
};
const templates = {
  cities: { en: en.announcement.derived.cities, hi: "अब {{cities_served}} में सेवा" },
  fee: { en: en.announcement.derived.fee, hi: "जाँच फ़ीस {{inspection_fee_from}} से" },
};
const saved: Announcement = { lines: [{ id: "a", en: "Call {{support_phone}}", hi: "कॉल {{support_phone}}", link: "/contact" }], derived: ["cities"] };

type Props = Parameters<typeof AnnouncementEditor>[0];
const renderEditor = (over: Partial<Props> = {}) =>
  render(
    <AnnouncementEditor
      value={saved}
      loaded="2026-12-15T05:00:00.000Z"
      templates={templates}
      values={{ en: values, hi: values }}
      tokens={[{ name: "support_phone", label: "Support phone" }]}
      canSave
      t={t}
      te={en.errors}
      {...over}
    />,
  );
const save = () => act(() => fireEvent.click(screen.getByRole("button", { name: t.save })));

beforeEach(() => vi.clearAllMocks());

describe("AnnouncementEditor", () => {
  it("shows the lines, derived lines with today's text, and previews in both languages", () => {
    renderEditor();
    expect(screen.getByLabelText("Line 1 · English")).toHaveValue("Call {{support_phone}}");
    expect(screen.getByRole("checkbox", { name: /Cities we serve/ })).toBeChecked();
    expect(screen.getByText("Today: “Now serving Begusarai”")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: /Lowest inspection fee/ })).not.toBeChecked();
    expect(screen.getByText(t.notKnown)).toBeInTheDocument();
    expect(screen.getByTestId("announcement-preview-en")).toHaveTextContent("Call +91 98765 43210Now serving Begusarai");
    expect(screen.getByTestId("announcement-preview-hi")).toHaveTextContent("कॉल +91 98765 43210अब Begusarai में सेवा");
  });

  it("add, type with a token, move, remove; nothing changed; then saves with the time it loaded", async () => {
    renderEditor();
    await save();
    expect(screen.getByRole("status")).toHaveTextContent(t.nothingChanged);
    expect(actions.saveAnnouncementAction).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: t.addLine }));
    fireEvent.change(screen.getByLabelText("Line 2 · English"), { target: { value: "Winter offer " } });
    fireEvent.change(screen.getByRole("combobox", { name: `${t.insertToken} · Line 2 · English` }), { target: { value: "support_phone" } });
    fireEvent.change(screen.getByRole("combobox", { name: `${t.insertToken} · Line 2 · English` }), { target: { value: "" } });
    expect(screen.getByLabelText("Line 2 · English")).toHaveValue("Winter offer {{support_phone}}");
    fireEvent.change(screen.getByLabelText("Line 2 · हिंदी"), { target: { value: "सर्दी ऑफ़र" } });
    expect(screen.getByRole("button", { name: `${t.moveDown}: Line 2` })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: `${t.moveUp}: Line 2` }));
    expect(screen.getByLabelText("Line 1 · English")).toHaveValue("Winter offer {{support_phone}}");
    fireEvent.click(screen.getByRole("button", { name: `${t.moveDown}: Line 1` }));
    fireEvent.click(screen.getByRole("checkbox", { name: /Cities we serve/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /Lowest inspection fee/ }));
    await save();
    const [input] = actions.saveAnnouncementAction.mock.calls[0]! as [{ value: Announcement; loaded: string }];
    expect(input.loaded).toBe("2026-12-15T05:00:00.000Z");
    expect(input.value.derived).toEqual(["fee"]);
    expect(input.value.lines.map((l) => [l.en, l.link])).toEqual([
      ["Call {{support_phone}}", "/contact"],
      ["Winter offer {{support_phone}}", null],
    ]);
    expect(screen.getByRole("status")).toHaveTextContent(t.saved);

    fireEvent.click(screen.getByRole("button", { name: `${t.remove}: Line 2` }));
    expect(screen.queryByLabelText("Line 2 · English")).toBeNull();
  });

  it("five lines at most; a bad link is caught before saving", async () => {
    renderEditor({ value: { lines: [], derived: [] }, loaded: null });
    expect(screen.getByText(t.noLines)).toBeInTheDocument();
    expect(screen.getByTestId("announcement-preview-en")).toHaveTextContent(t.previewEmpty);
    for (let i = 0; i < 4; i++) fireEvent.click(screen.getByRole("button", { name: t.addLine }));
    fireEvent.click(screen.getByRole("checkbox", { name: /Cities we serve/ }));
    expect(screen.getByRole("button", { name: t.addLine })).toBeDisabled();
    expect(screen.getByRole("checkbox", { name: /Lowest inspection fee/ })).toBeDisabled();
    const link = within(screen.getAllByTestId("announcement-line-form")[0]!).getByRole("textbox", { name: "Line 1 · Link (optional)" });
    fireEvent.change(link, { target: { value: "javascript:x" } });
    expect(link).toHaveAttribute("aria-invalid", "true");
    await save();
    expect(screen.getByRole("alert")).toHaveTextContent(t.linkInvalid);
    expect(actions.saveAnnouncementAction).not.toHaveBeenCalled();
  });

  it("refusals: what is missing, by line; other errors; offline", async () => {
    renderEditor();
    fireEvent.change(screen.getByLabelText("Line 1 · हिंदी"), { target: { value: "" } });
    actions.saveAnnouncementAction.mockResolvedValueOnce({ ok: false, code: "CONTENT_INCOMPLETE", detail: "lines.0.hi,lines.0.tokensEn,lines.1.placeholdersHi" });
    await save();
    expect(within(screen.getByTestId("announcement-problems")).getAllByRole("listitem").map((l) => l.textContent)).toEqual([
      "Line 1 · हिंदी",
      `Line 1 · ${t.tokens} · English`,
      `Line 2 · ${t.placeholders} · हिंदी`,
    ]);
    actions.saveAnnouncementAction.mockResolvedValueOnce({ ok: false, code: "CONTENT_CHANGED" });
    await save();
    expect(screen.getByRole("alert")).toHaveTextContent(en.errors.CONTENT_CHANGED);
    actions.saveAnnouncementAction.mockRejectedValueOnce(new Error("offline"));
    vi.spyOn(navigator, "onLine", "get").mockReturnValueOnce(false);
    await save();
    expect(screen.getByRole("alert")).toHaveTextContent(en.errors.network);
    actions.saveAnnouncementAction.mockRejectedValueOnce(new Error("boom"));
    await save();
    expect(screen.getByRole("alert")).toHaveTextContent(en.errors.generic);
    expect(announcementFieldLabel("lines.0.en", t)).toBe("Line 1 · English");
  });

  it("a newer save resets the form; read-only without publish rights", () => {
    const { rerender } = renderEditor();
    fireEvent.change(screen.getByLabelText("Line 1 · English"), { target: { value: "Changed" } });
    rerender(
      <AnnouncementEditor
        value={{ lines: [{ id: "b", en: "New", hi: "नया", link: null }], derived: [] }}
        loaded="2026-12-15T07:00:00.000Z"
        templates={templates}
        values={{ en: values, hi: values }}
        tokens={[]}
        canSave={false}
        t={t}
        te={en.errors}
      />,
    );
    expect(screen.getByLabelText("Line 1 · English")).toHaveValue("New");
    expect(screen.queryByRole("button", { name: t.save })).toBeNull();
    expect(screen.getByText(t.readOnly)).toBeInTheDocument();
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import en from "@/messages/en.json";
import { DEFAULT_THEME, type Theme } from "@/lib/brand/theme";
import { ThemeForm, ThemePreview } from "./theme-form";

// AC-T20 (09 §7.9 "How AC-T20 builds it"): Website → Theme.

type Result = { ok: true; value: { updatedAt: string; changed: boolean } } | { ok: false; code: string };
const actions = vi.hoisted(() => ({ saveThemeAction: vi.fn(async (_data: FormData): Promise<Result> => ({ ok: true, value: { updatedAt: "2026-12-14T10:00:00.000Z", changed: true } })) }));
vi.mock("@/lib/actions/admin-theme", () => actions);
const draw = vi.hoisted(() => ({ drawAppIcon: vi.fn(async (_src: string) => ({ png: new Blob(["png"], { type: "image/png" }), background: "#123456" })) }));
vi.mock("@/lib/brand/draw-icon", () => draw);

const t = en.admin.theme;
const LOGO = "01934567-0000-7000-8000-000000000001";
const ICON = "01934567-0000-7000-8000-000000000002";
const OTHER = "01934567-0000-7000-8000-000000000003";
const media = [
  { id: LOGO, name: "Logo", width: 512, height: 512, altEn: "" },
  { id: ICON, name: "Icon", width: 600, height: 600, altEn: "" },
  { id: OTHER, name: "Other", width: 300, height: 300, altEn: "" },
];
const saved: Theme = {
  preset: "teal",
  logoId: LOGO,
  appIcon: { sourceId: ICON, fileId: "01934567-0000-7000-8000-0000000000ff", background: "#ffffff" },
  festive: { accent: "diwali", startsAt: "2026-11-01T00:00:00.000Z", endsAt: "2026-11-05T12:30:00.000Z" },
};

type Props = Parameters<typeof ThemeForm>[0];
const renderForm = (over: Partial<Props> = {}) =>
  render(<ThemeForm theme={DEFAULT_THEME} loaded={null} media={media} canSave settingsHref="/en/admin/website/settings" t={t} te={en.errors} {...over} />);
const flush = () => act(async () => {});
const sent = () => JSON.parse(actions.saveThemeAction.mock.calls.at(-1)![0].get("input") as string);
const iconSent = () => actions.saveThemeAction.mock.calls.at(-1)![0].get("icon");
const save = async () => {
  fireEvent.click(screen.getByRole("button", { name: t.save }));
  await flush();
};
const select = (label: string, value: string) => fireEvent.change(screen.getByRole("combobox", { name: label }), { target: { value } });

beforeEach(() => vi.clearAllMocks());

describe("ThemePreview", () => {
  it("sets every colour variable for its own box", () => {
    render(<ThemePreview preset="royal" accent="holi" logoSrc="/api/files/x" t={t.sample} />);
    const box = screen.getByTestId("theme-preview");
    expect(box.style.getPropertyValue("--color-navy-700")).toBe("#183280");
    expect(box.style.getPropertyValue("--color-orange-500")).toBe("#f78fc6");
    expect(box).toHaveAttribute("data-accent", "holi");
    expect(screen.getByTestId("logo-image")).toHaveAttribute("src", "/api/files/x");
  });

  it("without an accent: today's orange, the house mark", () => {
    render(<ThemePreview preset="navy" accent={null} logoSrc={null} t={t.sample} />);
    expect(screen.getByTestId("theme-preview").style.getPropertyValue("--color-orange-500")).toBe("#f28c20");
    expect(screen.queryByTestId("logo-image")).toBeNull();
  });
});

describe("ThemeForm", () => {
  it("saves a preset, a festive window and a new icon drawn in the browser", async () => {
    renderForm();
    expect(screen.getByRole("radio", { name: /GharCare Navy/ })).toBeChecked();
    expect(screen.getByText(t.inUse)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: /Royal Blue/ }));
    expect(screen.getByTestId("theme-preview")).toHaveAttribute("data-preset", "royal");

    // An accent needs its end; the end must come after the start.
    select(t.accent, "chhath");
    expect(screen.getByText(t.endsRequired)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: t.save })).toBeDisabled();
    fireEvent.change(screen.getByLabelText(t.starts), { target: { value: "2026-11-07T10:00" } });
    fireEvent.change(screen.getByLabelText(t.ends), { target: { value: "2026-11-07T09:00" } });
    expect(screen.getByText(t.window)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(t.ends), { target: { value: "2026-11-08T22:00" } });
    expect(screen.queryByText(t.window)).toBeNull();

    select(t.logo, LOGO);
    select(t.appIcon, ICON);
    expect(screen.getByTestId("icon-preview")).toBeInTheDocument();
    await save();
    expect(draw.drawAppIcon).toHaveBeenCalledWith(`/api/files/${ICON}`);
    expect(sent()).toEqual({
      preset: "royal",
      logoId: LOGO,
      appIcon: { sourceId: ICON, background: "#123456" },
      festive: { accent: "chhath", startsAt: "2026-11-07T10:00:00+05:30", endsAt: "2026-11-08T22:00:00+05:30" },
      loaded: null,
    });
    expect(iconSent()).toBeInstanceOf(Blob);
    expect(screen.getByRole("status")).toHaveTextContent(t.saved);

    // Saved again: the same icon isn't drawn again; the new `loaded` goes back.
    await save();
    expect(draw.drawAppIcon).toHaveBeenCalledTimes(1);
    expect(sent()).toMatchObject({ appIcon: { sourceId: ICON, background: "#123456" }, loaded: "2026-12-14T10:00:00.000Z" });
    expect(iconSent()).toBeNull();
  });

  it("starts from the saved theme; keeps its icon; removes the icon and accent", async () => {
    actions.saveThemeAction.mockResolvedValueOnce({ ok: true, value: { updatedAt: "2026-12-14T10:00:00.000Z", changed: false } });
    renderForm({ theme: saved, loaded: "2026-12-14T09:00:00.000Z" });
    expect(screen.getByRole("radio", { name: /Deep Teal/ })).toBeChecked();
    expect(screen.getByLabelText(t.ends)).toHaveValue("2026-11-05T18:00");
    await save();
    expect(draw.drawAppIcon).not.toHaveBeenCalled();
    expect(sent()).toMatchObject({ appIcon: { sourceId: ICON, background: "#ffffff" }, festive: { accent: "diwali" }, loaded: "2026-12-14T09:00:00.000Z" });
    expect(screen.getByRole("status")).toHaveTextContent(t.nothingChanged);

    select(t.appIcon, "");
    select(t.accent, "");
    expect(screen.getByLabelText(t.starts)).toBeDisabled();
    await save();
    expect(sent()).toMatchObject({ appIcon: null, festive: null });
    // Picking it again later draws it again.
    select(t.appIcon, ICON);
    await save();
    expect(draw.drawAppIcon).toHaveBeenCalledTimes(1);
  });

  it("errors: a picture that can't be drawn, a refusal, the network; read-only; no pictures", async () => {
    renderForm();
    select(t.appIcon, OTHER);
    draw.drawAppIcon.mockRejectedValueOnce(new Error("decode"));
    await save();
    expect(screen.getByRole("alert")).toHaveTextContent(t.iconFailed);
    expect(actions.saveThemeAction).not.toHaveBeenCalled();

    actions.saveThemeAction.mockResolvedValueOnce({ ok: false, code: "CONTENT_CHANGED" });
    await save();
    expect(screen.getByRole("alert")).toHaveTextContent(en.errors.CONTENT_CHANGED);

    actions.saveThemeAction.mockRejectedValueOnce(new Error("offline"));
    await save();
    expect(screen.getByRole("alert")).toHaveTextContent(en.errors.generic);
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    actions.saveThemeAction.mockRejectedValueOnce(new Error("offline"));
    await save();
    expect(screen.getByRole("alert")).toHaveTextContent(en.errors.network);
    online.mockRestore();
  });

  it("read-only without cms.publish; a hint when the library is empty", () => {
    renderForm({ canSave: false, media: [] });
    expect(screen.getByRole("button", { name: t.save })).toBeDisabled();
    expect(screen.getByText(t.readOnly)).toBeInTheDocument();
    expect(screen.getByText(t.noMedia)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: t.shareImageLink })).toHaveAttribute("href", "/en/admin/website/settings");
  });
});

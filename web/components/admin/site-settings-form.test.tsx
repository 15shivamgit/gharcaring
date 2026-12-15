import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import en from "@/messages/en.json";
import hi from "@/messages/hi.json";
import { siteSettingDefaults, type SiteSettingValues } from "@/lib/cms/site-settings";
import { SiteSettingsForm } from "./site-settings-form";
import { WebsiteTabs } from "./website-tabs";
import { PromoTabs } from "./promo-tabs";

// AC-T10 (09 §7.1): Website → Site settings, and the Website tabs.

type Result = { ok: true; value: number } | { ok: false; code: string };
const actions = vi.hoisted(() => ({ saveSiteSettingsAction: vi.fn(async (..._args: unknown[]): Promise<Result> => ({ ok: true, value: 1 })) }));
vi.mock("@/lib/actions/admin-cms", () => actions);

const t = en.admin.siteSettings;
const te = en.errors;
const IMG = "0193a5b2-7c1d-7e00-8000-0000000000aa";
const media = [{ id: IMG, name: "Share card", width: 1200, height: 630, altEn: "GharCare" }];
const LOADED = { contact: "2026-12-10T05:00:00.000Z" };

type Props = Parameters<typeof SiteSettingsForm>[0];
const base = (): Props => ({ initial: siteSettingDefaults(en, hi), loaded: LOADED, media, canSave: true, t, te });
const show = (props: Partial<Props> = {}) => render(<SiteSettingsForm {...base()} {...props} />);
const type = (label: string, value: string) => act(async () => void fireEvent.change(screen.getByLabelText(label), { target: { value } }));
const save = () => act(async () => void fireEvent.click(screen.getByRole("button", { name: t.save })));
const sent = () => actions.saveSiteSettingsAction.mock.calls.at(-1)![0] as { values: Record<string, Record<string, string>>; loaded: Record<string, string | null> };

beforeEach(() => {
  vi.clearAllMocks();
  Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
});

describe("SiteSettingsForm", () => {
  it("shows every group with the current values; the phone lives in Settings", () => {
    show();
    for (const group of Object.values(t.groups)) expect(screen.getByRole("group", { name: group })).toBeInTheDocument();
    expect(screen.getByText(t.phoneNote)).toBeInTheDocument();
    expect(screen.getByLabelText("Tagline (English)")).toHaveValue(siteSettingDefaults(en, hi).site.taglineEn);
    expect(screen.getByLabelText(t.fields.facebook)).toHaveAttribute("placeholder", "https://");
    expect(screen.getByLabelText(t.fields.email)).toHaveAttribute("type", "email");
    expect(screen.getByLabelText(t.fields.ogImageId)).toHaveValue("");
  });

  it("nothing changed: says so without a request", async () => {
    show();
    await save();
    expect(actions.saveSiteSettingsAction).not.toHaveBeenCalled();
    expect(screen.getByRole("status")).toHaveTextContent(t.nothingChanged);
  });

  it("sends only the changed groups, each with the time it was loaded", async () => {
    show();
    await type(t.fields.email, "help@example.in");
    await type("Office address (Hindi)", "पटना");
    await type(t.fields.instagram, "https://instagram.com/gharcare");
    await act(async () => void fireEvent.change(screen.getByLabelText(t.fields.ogImageId), { target: { value: IMG } }));
    await save();
    expect(Object.keys(sent().values).sort()).toEqual(["contact", "seo", "social"]);
    expect(sent().values.contact).toMatchObject({ email: "help@example.in", addressHi: "पटना" });
    expect(sent().values.social!.instagram).toBe("https://instagram.com/gharcare");
    expect(sent().values.seo!.ogImageId).toBe(IMG);
    expect(sent().loaded).toEqual({ contact: LOADED.contact, social: null, seo: null });
    expect(screen.getByRole("status")).toHaveTextContent(t.saved);
  });

  it("a refusal, a failure or no network shows as an alert; a spinner while saving", async () => {
    show();
    await type("Footer text (English)", "Made in Patna");
    actions.saveSiteSettingsAction.mockResolvedValueOnce({ ok: false, code: "CONTENT_CHANGED" });
    await save();
    expect(screen.getByRole("alert")).toHaveTextContent(te.CONTENT_CHANGED);
    await type("Footer text (English)", "Made in Patna.");
    expect(screen.queryByRole("alert")).toBeNull();
    actions.saveSiteSettingsAction.mockRejectedValueOnce(new Error("down"));
    await save();
    expect(screen.getByRole("alert")).toHaveTextContent(te.generic);
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
    actions.saveSiteSettingsAction.mockRejectedValueOnce(new Error("down"));
    await save();
    expect(screen.getByRole("alert")).toHaveTextContent(te.network);
    let finish: (r: Result) => void = () => {};
    actions.saveSiteSettingsAction.mockImplementationOnce(() => new Promise<Result>((resolve) => (finish = resolve)));
    await save();
    expect(screen.getByRole("button", { name: t.save })).toBeDisabled();
    await act(async () => finish({ ok: true, value: 1 }));
    expect(screen.getByRole("button", { name: t.save })).toBeEnabled();
  });

  it("new values from the server (after a save) replace the form's", async () => {
    const view = show();
    await type("Tagline (English)", "Local");
    const next: SiteSettingValues = { ...siteSettingDefaults(en, hi), site: { taglineEn: "Saved tagline", taglineHi: "सेव" } };
    view.rerender(<SiteSettingsForm {...base()} initial={next} loaded={{ ...LOADED, site: "2026-12-10T06:00:00.000Z" }} />);
    expect(screen.getByLabelText("Tagline (English)")).toHaveValue("Saved tagline");
  });

  it("without publish rights: read only", () => {
    show({ canSave: false, loaded: {} });
    expect(screen.queryByRole("button", { name: t.save })).toBeNull();
    expect(screen.getByText(t.readOnly)).toBeInTheDocument();
  });

  it("tracking (AC-T22): three id fields with their shapes as hints, sent as typed", async () => {
    show();
    const group = screen.getByRole("group", { name: t.groups.tracking });
    expect(group).toHaveTextContent(t.trackingNote);
    expect(screen.getByLabelText(t.fields.ga4)).toHaveAttribute("placeholder", "G-XXXXXXXXXX");
    expect(screen.getByLabelText(t.fields.metaPixel)).toHaveAttribute("spellcheck", "false");
    await type(t.fields.ga4, "g-ab12cd34ef");
    await save();
    expect(sent()).toEqual({ values: { tracking: { ga4: "g-ab12cd34ef", metaPixel: "", googleAds: "" } }, loaded: { tracking: null } });
  });

  it("a stored group without some keys shows them empty", () => {
    const initial = { ...siteSettingDefaults(en, hi), contact: {} } as unknown as SiteSettingValues;
    show({ initial });
    expect(screen.getByLabelText(t.fields.email)).toHaveValue("");
    expect(screen.getByLabelText("Opening hours (Hindi)")).toHaveValue("");
  });
});

describe("WebsiteTabs", () => {
  it("links the three tabs and marks the current one", () => {
    render(<WebsiteTabs base="/hi/admin/website" current="settings" t={en.admin.websiteTabs} />);
    const nav = screen.getByRole("navigation", { name: en.admin.websiteTabs.label });
    expect(nav).toBeInTheDocument();
    expect(screen.getByRole("link", { name: en.admin.websiteTabs.home })).toHaveAttribute("href", "/hi/admin/website/home");
    expect(screen.getByRole("link", { name: en.admin.websiteTabs.settings })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: en.admin.websiteTabs.media })).not.toHaveAttribute("aria-current");
    // AC-T12: FAQs and Testimonials.
    expect(screen.getByRole("link", { name: en.admin.websiteTabs.faqs })).toHaveAttribute("href", "/hi/admin/website/faqs");
    expect(screen.getByRole("link", { name: en.admin.websiteTabs.testimonials })).toHaveAttribute("href", "/hi/admin/website/testimonials");
  });
});

describe("PromoTabs (AC-T22)", () => {
  it("Banners · Announcement bar · Popups, the current one marked", () => {
    render(<PromoTabs base="/en/admin/website/banners" current="popups" t={en.admin.promoTabs} />);
    expect(screen.getByRole("navigation", { name: en.admin.promoTabs.label })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: en.admin.promoTabs.banners })).toHaveAttribute("href", "/en/admin/website/banners");
    expect(screen.getByRole("link", { name: en.admin.promoTabs.announcement })).toHaveAttribute("href", "/en/admin/website/banners/announcement");
    expect(screen.getByRole("link", { name: en.admin.promoTabs.popups })).toHaveAttribute("aria-current", "page");
  });
});

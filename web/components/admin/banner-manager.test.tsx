import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import en from "@/messages/en.json";
import type { TokenValues } from "@/lib/cms/tokens";
import { BannerManager, bannerFieldLabel, type AdminBannerView } from "./banner-manager";

// AC-T13 (09 §7.3 "How AC-T13 builds it", §7.5): Website → Banners.

type Result = { ok: true; value?: unknown } | { ok: false; code: string; detail?: string };
const actions = vi.hoisted(() => ({
  saveBannerAction: vi.fn(async (..._args: unknown[]): Promise<Result> => ({ ok: true, value: { id: "x", updatedAt: "2026-12-13T06:00:00.000Z" } })),
  deleteBannerAction: vi.fn(async (..._args: unknown[]): Promise<Result> => ({ ok: true, value: {} })),
}));
vi.mock("@/lib/actions/admin-banners", () => actions);
vi.mock("@/lib/analytics/track", () => ({ track: vi.fn() }));

const t = en.admin.banners;
const values: TokenValues = { tokens: { warranty_days: "30" }, conditions: {}, labels: { warranty_days: "Warranty days" } };

const item = (over: Partial<AdminBannerView>): AdminBannerView => ({
  id: "b1",
  placement: "app_home",
  messageEn: "Winter offer: {{warranty_days}}-day warranty",
  messageHi: "सर्दी ऑफ़र",
  link: "/services/geyser-repair",
  style: "offer",
  cities: ["begusarai"],
  startsAt: "2026-12-01T03:30:00.000Z",
  endsAt: "2027-01-31T18:29:00.000Z",
  priority: 7,
  isPublished: true,
  updatedAt: "2026-12-13T05:00:00.000Z",
  state: "live",
  clicks: 12,
  ...over,
});
const items = [
  item({}),
  item({ id: "b2", messageEn: "", placement: "site_top", cities: [], startsAt: null, endsAt: null, isPublished: false, state: "draft", clicks: 0, link: null, style: "info" }),
  item({ id: "b3", messageEn: "Diwali", state: "scheduled", startsAt: "2027-10-20T00:00:00.000Z", endsAt: null, cities: ["patna", "old-town"] }),
];

type Props = Parameters<typeof BannerManager>[0];
const renderManager = (over: Partial<Props> = {}) =>
  render(
    <BannerManager
      banners={items}
      values={{ en: values, hi: values }}
      tokens={[{ name: "warranty_days", label: "Warranty days" }]}
      canPublish
      locale="en"
      t={t}
      tb={en.banners}
      te={en.errors}
      {...over}
    />,
  );

const form = () => screen.getByTestId("banner-form");

beforeEach(() => vi.clearAllMocks());

describe("BannerManager", () => {
  it("lists banners by state with place, cities, window, priority and clicks", () => {
    renderManager();
    const live = within(screen.getByRole("region", { name: t.states.live }));
    const row = live.getByTestId("banner-row-b1");
    expect(row).toHaveTextContent("Winter offer: {{warranty_days}}-day warranty");
    expect(row).toHaveTextContent(t.places.app_home);
    expect(row).toHaveTextContent("Begusarai");
    expect(row).toHaveTextContent("Priority 7");
    expect(row).toHaveTextContent("Clicks in the last 30 days: 12");
    expect(row).toHaveTextContent("From 1 Dec 2026, 9:00 am · until 31 Jan 2027, 11:59 pm");
    const draft = screen.getByTestId("banner-row-b2");
    expect(draft).toHaveTextContent(t.untitled);
    expect(draft).toHaveTextContent(t.allCities);
    expect(draft).toHaveTextContent(t.noWindow);
    expect(screen.getByRole("region", { name: t.states.scheduled })).toHaveTextContent("Diwali");
    expect(screen.getByTestId("banner-row-b3")).toHaveTextContent("Patna, old-town"); // a city no longer in the list keeps its key
    expect(screen.queryByRole("region", { name: t.states.ended })).toBeNull();
  });

  it("empty list", () => {
    renderManager({ banners: [] });
    expect(screen.getByText(t.empty)).toBeInTheDocument();
  });

  it("a new banner: placement, messages with a token, preview in both languages, link check, India times", async () => {
    renderManager();
    fireEvent.click(screen.getByRole("button", { name: t.newBanner }));
    expect(within(form()).getByRole("heading", { name: t.newTitle })).toBeInTheDocument();
    const previews = screen.getByTestId("banner-previews");
    expect(within(previews).getAllByText(t.previewEmpty)).toHaveLength(2);

    fireEvent.change(screen.getByLabelText(`${t.message} · ${t.english}`), { target: { value: "Offer: " } });
    fireEvent.change(screen.getByRole("combobox", { name: `${t.insertToken} · ${t.english}` }), { target: { value: "warranty_days" } });
    expect(screen.getByLabelText(`${t.message} · ${t.english}`)).toHaveValue("Offer: {{warranty_days}}");
    fireEvent.change(screen.getByRole("combobox", { name: `${t.insertToken} · ${t.hindi}` }), { target: { value: "" } });
    fireEvent.change(screen.getByLabelText(`${t.message} · ${t.hindi}`), { target: { value: "ऑफ़र" } });
    expect(within(previews).getByText("Offer: 30")).toBeInTheDocument();
    expect(within(previews).getByText("ऑफ़र")).toBeInTheDocument();
    expect(screen.getByText("24 / 160")).toBeInTheDocument();

    // Cities: on for the app, off (with the reason) for the website top.
    fireEvent.click(screen.getByLabelText("Patna"));
    fireEvent.click(screen.getByLabelText("Begusarai"));
    fireEvent.click(screen.getByLabelText("Patna")); // off again
    expect(screen.getByText(t.citiesHint)).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText(new RegExp(t.places.site_top)));
    expect(screen.getByText(t.citiesSiteTop)).toBeInTheDocument();
    expect(screen.getByLabelText("Begusarai")).not.toBeChecked();
    expect(within(previews).getAllByTestId("banner-preview")[0]!.className).toContain("px-4");
    fireEvent.click(screen.getByLabelText(new RegExp(t.places.app_home)));

    // A bad link is refused before saving.
    const link = screen.getByLabelText(t.link);
    fireEvent.change(link, { target: { value: "//evil.example" } });
    expect(link).toHaveAttribute("aria-invalid", "true");
    await act(async () => fireEvent.click(screen.getByRole("button", { name: t.save })));
    expect(screen.getByRole("alert")).toHaveTextContent(t.linkInvalid);
    expect(actions.saveBannerAction).not.toHaveBeenCalled();
    fireEvent.change(link, { target: { value: "https://example.org/offer" } });

    fireEvent.change(screen.getByLabelText(t.style), { target: { value: "warning" } });
    fireEvent.change(screen.getByLabelText(t.starts), { target: { value: "2026-12-20T09:00" } });
    fireEvent.change(screen.getByLabelText(t.ends), { target: { value: "2027-01-31T23:59" } });
    fireEvent.change(screen.getByLabelText(t.priority), { target: { value: "9" } });
    fireEvent.click(screen.getByLabelText(t.liveLabel));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: t.save })));
    expect(actions.saveBannerAction).toHaveBeenCalledWith({
      placement: "app_home",
      messageEn: "Offer: {{warranty_days}}",
      messageHi: "ऑफ़र",
      link: "https://example.org/offer",
      style: "warning",
      cities: ["begusarai"],
      startsAt: "2026-12-20T09:00:00+05:30",
      endsAt: "2027-01-31T23:59:00+05:30",
      priority: 9,
      isPublished: true,
      loaded: null,
    });
    expect(screen.queryByTestId("banner-form")).toBeNull();
    expect(screen.getByRole("status")).toHaveTextContent(t.saved);
  });

  it("a site-top banner is saved without cities", async () => {
    renderManager();
    fireEvent.click(screen.getByRole("button", { name: `${t.edit}: Winter offer: {{warranty_days}}-day warranty` }));
    fireEvent.click(screen.getByLabelText(new RegExp(t.places.site_top)));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: t.save })));
    expect(actions.saveBannerAction).toHaveBeenCalledWith(expect.objectContaining({ id: "b1", placement: "site_top", cities: [], loaded: "2026-12-13T05:00:00.000Z" }));
  });

  it("edit: fields filled in India time; refusals listed; delete with a confirm", async () => {
    renderManager();
    fireEvent.click(screen.getByRole("button", { name: `${t.edit}: Winter offer: {{warranty_days}}-day warranty` }));
    expect(within(form()).getByRole("heading", { name: t.editTitle })).toBeInTheDocument();
    expect(screen.getByLabelText(t.starts)).toHaveValue("2026-12-01T09:00");
    expect(screen.getByLabelText(t.ends)).toHaveValue("2027-01-31T23:59");
    expect(screen.getByLabelText(t.link)).toHaveValue("/services/geyser-repair");
    expect(screen.getByLabelText("Begusarai")).toBeChecked();
    expect(screen.getByLabelText(t.liveLabel)).toBeChecked();
    expect(within(screen.getByTestId("banner-previews")).getAllByText("Winter offer: 30-day warranty")).toHaveLength(1);

    actions.saveBannerAction.mockResolvedValueOnce({ ok: false, code: "CONTENT_INCOMPLETE", detail: "messageHi,tokensEn,placeholdersHi,window" });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: t.save })));
    expect(screen.getByRole("alert")).toHaveTextContent(t.incomplete);
    expect(screen.getByTestId("banner-problems")).toHaveTextContent(`${t.message} · ${t.hindi}${t.tokens} · ${t.english}${t.placeholders} · ${t.hindi}${t.window}`);

    actions.saveBannerAction.mockResolvedValueOnce({ ok: false, code: "CONTENT_CHANGED" });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: t.save })));
    expect(screen.getByRole("alert")).toHaveTextContent(en.errors.CONTENT_CHANGED);

    fireEvent.click(screen.getByRole("button", { name: t.delete }));
    fireEvent.click(screen.getByRole("button", { name: t.keep }));
    fireEvent.click(screen.getByRole("button", { name: t.delete }));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: t.deleteYes })));
    expect(actions.deleteBannerAction).toHaveBeenCalledWith("b1");
    expect(screen.getByRole("status")).toHaveTextContent(t.deleted);
  });

  it("a draft-only editor can't tick Live; a new form has no Delete; Cancel closes", () => {
    renderManager({ canPublish: false });
    fireEvent.click(screen.getByRole("button", { name: `${t.edit}: ${t.untitled}` }));
    expect(screen.getByLabelText(t.liveLabel)).toBeDisabled();
    expect(screen.getByText(t.noPublish)).toBeInTheDocument();
    expect(screen.getByLabelText("Begusarai")).toBeDisabled(); // a website-top banner
    fireEvent.click(screen.getByRole("button", { name: t.newBanner }));
    expect(screen.queryByRole("button", { name: t.delete })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: t.cancel }));
    expect(screen.queryByTestId("banner-form")).toBeNull();
  });

  it("network trouble: offline or generic", async () => {
    renderManager();
    fireEvent.click(screen.getByRole("button", { name: t.newBanner }));
    actions.saveBannerAction.mockRejectedValueOnce(new Error("offline"));
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: t.save })));
    expect(screen.getByRole("alert")).toHaveTextContent(en.errors.network);
    online.mockReturnValue(true);
    actions.saveBannerAction.mockRejectedValueOnce(new Error("boom"));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: t.save })));
    expect(screen.getByRole("alert")).toHaveTextContent(en.errors.generic);
    online.mockRestore();
  });
});

describe("bannerFieldLabel", () => {
  it("names the field and its language", () => {
    expect(bannerFieldLabel("messageEn", t)).toBe(`${t.message} · ${t.english}`);
    expect(bannerFieldLabel("window", t)).toBe(t.window);
    expect(bannerFieldLabel("oddHi", t)).toBe(`oddHi · ${t.hindi}`);
  });
});

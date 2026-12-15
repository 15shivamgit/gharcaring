import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import en from "@/messages/en.json";
import type { TokenValues } from "@/lib/cms/tokens";
import { PopupManager, popupFieldLabel, type AdminPopupView } from "./popup-manager";

// AC-T22 (09 §7.12): Website → Banners → Popups.

type Result = { ok: true; value?: unknown } | { ok: false; code: string; detail?: string };
const actions = vi.hoisted(() => ({
  savePopupAction: vi.fn(async (..._a: unknown[]): Promise<Result> => ({ ok: true, value: { id: "x", updatedAt: "2026-12-15T06:00:00.000Z" } })),
  deletePopupAction: vi.fn(async (..._a: unknown[]): Promise<Result> => ({ ok: true, value: {} })),
}));
vi.mock("@/lib/actions/admin-promos", () => actions);

const t = en.admin.popups;
const values: TokenValues = { tokens: { warranty_days: "30" }, conditions: {}, labels: { warranty_days: "Warranty days" } };
const IMG = "11111111-1111-4111-8111-111111111111";
const media = [{ id: IMG, name: "geyser.webp", width: 800, height: 400, altEn: "A geyser" }];

const item = (over: Partial<AdminPopupView>): AdminPopupView => ({
  id: "p1",
  audience: "customers",
  cities: ["begusarai"],
  titleEn: "Winter offer",
  titleHi: "सर्दी ऑफ़र",
  bodyEn: "{{warranty_days}}-day warranty",
  bodyHi: "{{warranty_days}} दिन की वारंटी",
  imageAssetId: IMG,
  ctaLabelEn: "Book",
  ctaLabelHi: "बुक करें",
  link: "/services/geyser-repair",
  trigger: "scroll",
  startsAt: "2026-12-01T03:30:00.000Z",
  endsAt: "2027-01-31T18:29:00.000Z",
  isPublished: true,
  updatedAt: "2026-12-14T05:00:00.000Z",
  state: "live",
  clicks: 4,
  ...over,
});
const items = [
  item({}),
  item({ id: "p2", audience: "visitors", cities: [], titleEn: "", startsAt: null, endsAt: null, isPublished: false, state: "draft", clicks: 0, imageAssetId: null, link: null, ctaLabelEn: "", ctaLabelHi: "", trigger: "delay" }),
  item({ id: "p3", titleEn: "Old", state: "ended", cities: [] }),
  item({ id: "p4", titleEn: "Older", state: "ended", cities: ["old-town"] }),
];

type Props = Parameters<typeof PopupManager>[0];
const renderManager = (over: Partial<Props> = {}) =>
  render(<PopupManager popups={items} media={media} values={{ en: values, hi: values }} tokens={[{ name: "warranty_days", label: "Warranty days" }]} canPublish locale="en" t={t} te={en.errors} {...over} />);
const form = () => screen.getByTestId("popup-form");
const submit = () => act(() => fireEvent.click(within(form()).getByRole("button", { name: t.save })));

beforeEach(() => vi.clearAllMocks());

describe("PopupManager", () => {
  it("lists popups by state with audience, cities, trigger, window and clicks", () => {
    renderManager();
    const row = within(screen.getByRole("region", { name: t.states.live })).getByTestId("popup-row-p1");
    expect(row).toHaveTextContent("Winter offer");
    expect(row).toHaveTextContent(t.audiences.customers);
    expect(row).toHaveTextContent("Begusarai");
    expect(row).toHaveTextContent(t.triggers.scroll);
    expect(row).toHaveTextContent("Clicks in the last 30 days: 4");
    expect(row).toHaveTextContent("From 1 Dec 2026, 9:00 am · until 31 Jan 2027, 11:59 pm");
    const draft = screen.getByTestId("popup-row-p2");
    expect(draft).toHaveTextContent(t.untitled);
    expect(draft).toHaveTextContent(t.noWindow);
    expect(draft).not.toHaveTextContent(t.allCities);
    expect(screen.getByTestId("popup-row-p3")).toHaveTextContent(t.allCities);
    // a city no longer on the list still shows by its key
    expect(screen.getByTestId("popup-row-p4")).toHaveTextContent("old-town");
    expect(screen.queryByRole("region", { name: t.states.scheduled })).toBeNull();
  });

  it("a new popup: fill it in with a token, picture and button; previews; saves as a draft", async () => {
    renderManager({ popups: [] });
    expect(screen.getByText(t.empty)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: t.newPopup }));
    expect(within(form()).getByRole("group", { name: t.cities })).toBeDisabled();
    expect(screen.getByText(t.citiesVisitors)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Title · English"), { target: { value: "Winter offer" } });
    fireEvent.change(screen.getByLabelText("Title · हिंदी"), { target: { value: "सर्दी ऑफ़र" } });
    fireEvent.change(screen.getByLabelText("Text · English"), { target: { value: "Warranty " } });
    const insert = screen.getByRole("combobox", { name: `${t.insertToken} · Text · English` });
    fireEvent.change(insert, { target: { value: "warranty_days" } });
    fireEvent.change(insert, { target: { value: "" } });
    expect(screen.getByLabelText("Text · English")).toHaveValue("Warranty {{warranty_days}}");
    fireEvent.change(screen.getByLabelText("Text · हिंदी"), { target: { value: "वारंटी" } });
    fireEvent.change(screen.getByLabelText("Button label · English"), { target: { value: "Book" } });
    fireEvent.change(screen.getByLabelText("Button label · हिंदी"), { target: { value: "बुक करें" } });
    fireEvent.change(screen.getByRole("combobox", { name: t.image }), { target: { value: IMG } });
    expect(within(screen.getByTestId("popup-preview-en")).getByRole("presentation")).toHaveAttribute("src", `/api/files/${IMG}`);
    expect(screen.getByTestId("popup-preview-en")).not.toHaveTextContent("Book");
    fireEvent.change(screen.getByLabelText(t.link), { target: { value: "/services/geyser-repair" } });
    expect(screen.getByTestId("popup-preview-en")).toHaveTextContent("Winter offerWarranty 30Book");
    expect(screen.getByTestId("popup-preview-hi")).toHaveTextContent("सर्दी ऑफ़र");
    fireEvent.change(within(form()).getByRole("combobox", { name: t.trigger }), { target: { value: "scroll" } });
    fireEvent.change(screen.getByLabelText(t.starts), { target: { value: "2026-12-20T09:00" } });
    await submit();
    expect(actions.savePopupAction).toHaveBeenCalledWith({
      audience: "visitors",
      cities: [],
      titleEn: "Winter offer",
      titleHi: "सर्दी ऑफ़र",
      bodyEn: "Warranty {{warranty_days}}",
      bodyHi: "वारंटी",
      imageAssetId: IMG,
      ctaLabelEn: "Book",
      ctaLabelHi: "बुक करें",
      link: "/services/geyser-repair",
      trigger: "scroll",
      startsAt: "2026-12-20T09:00:00+05:30",
      endsAt: null,
      isPublished: false,
      loaded: null,
    });
    expect(screen.queryByTestId("popup-form")).toBeNull();
    expect(screen.getByRole("status")).toHaveTextContent(t.saved);
  });

  it("edit: customers with cities, publish; what is missing comes back by name; a bad link is caught", async () => {
    renderManager();
    fireEvent.click(screen.getByRole("button", { name: `${t.edit}: Winter offer` }));
    expect(screen.getByLabelText(t.ends)).toHaveValue("2027-01-31T23:59");
    fireEvent.change(screen.getByLabelText(t.ends), { target: { value: "2027-01-31T22:00" } });
    fireEvent.click(within(form()).getByRole("checkbox", { name: "Patna" }));
    fireEvent.click(within(form()).getByRole("checkbox", { name: "Begusarai" }));
    fireEvent.click(within(form()).getByRole("checkbox", { name: "Begusarai" }));
    actions.savePopupAction.mockResolvedValueOnce({ ok: false, code: "CONTENT_INCOMPLETE", detail: "overlap,imageAlt,window,bodyHi,ctaEn,tokensHi,placeholdersEn" });
    await submit();
    expect(actions.savePopupAction.mock.calls[0]![0]).toMatchObject({ id: "p1", cities: ["begusarai", "patna"], isPublished: true, loaded: "2026-12-14T05:00:00.000Z" });
    expect(within(screen.getByTestId("popup-problems")).getAllByRole("listitem").map((l) => l.textContent)).toEqual([
      t.overlap,
      t.imageAlt,
      t.window,
      `${t.body} · हिंदी`,
      `${t.cta} · English`,
      `${t.tokens} · हिंदी`,
      `${t.placeholders} · English`,
    ]);
    fireEvent.click(screen.getByRole("radio", { name: new RegExp(t.audiences.visitors) }));
    fireEvent.change(screen.getByLabelText(t.link), { target: { value: "ftp://x" } });
    expect(screen.getByText(t.linkInvalid)).toBeInTheDocument();
    await submit();
    expect(actions.savePopupAction).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("alert")).toHaveTextContent(t.linkInvalid);
    fireEvent.change(screen.getByLabelText(t.link), { target: { value: "" } });
    fireEvent.click(screen.getByLabelText(t.liveLabel));
    await submit();
    expect(actions.savePopupAction.mock.calls[1]![0]).toMatchObject({ audience: "visitors", cities: [], link: "", isPublished: false });
    expect(popupFieldLabel("titleEn", t)).toBe(`${t.title} · English`);
    expect(popupFieldLabel("other", t)).toBe("other · English");
  });

  it("errors, offline, cancel, delete with confirm; no publish rights", async () => {
    renderManager({ canPublish: false });
    fireEvent.click(screen.getByRole("button", { name: `${t.edit}: ${t.untitled}` }));
    expect(screen.getByLabelText(t.liveLabel)).toBeDisabled();
    expect(screen.getByText(t.noPublish)).toBeInTheDocument();
    actions.savePopupAction.mockResolvedValueOnce({ ok: false, code: "CONTENT_CHANGED" });
    await submit();
    expect(screen.getByRole("alert")).toHaveTextContent(en.errors.CONTENT_CHANGED);
    actions.savePopupAction.mockRejectedValueOnce(new Error("x"));
    vi.spyOn(navigator, "onLine", "get").mockReturnValueOnce(false);
    await submit();
    expect(screen.getByRole("alert")).toHaveTextContent(en.errors.network);
    actions.savePopupAction.mockRejectedValueOnce(new Error("x"));
    await submit();
    expect(screen.getByRole("alert")).toHaveTextContent(en.errors.generic);

    fireEvent.click(within(form()).getByRole("button", { name: t.delete }));
    fireEvent.click(screen.getByRole("button", { name: t.keep }));
    fireEvent.click(within(form()).getByRole("button", { name: t.delete }));
    await act(() => fireEvent.click(screen.getByRole("button", { name: t.deleteYes })));
    expect(actions.deletePopupAction).toHaveBeenCalledWith("p2");
    expect(screen.getByRole("status")).toHaveTextContent(t.deleted);

    fireEvent.click(screen.getByRole("button", { name: t.newPopup }));
    expect(within(form()).queryByRole("button", { name: t.delete })).toBeNull();
    fireEvent.click(within(form()).getByRole("button", { name: t.cancel }));
    expect(screen.queryByTestId("popup-form")).toBeNull();
  });
});

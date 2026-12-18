import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import en from "@/messages/en.json";
import { CityPageEditor, cityFieldLabel, type CityPageEditorProps } from "./city-page-editor";

// P8-T07 + AC-T14 (09 §7.3): Website → SEO & city pages → one city page.

type Result = { ok: true; value: { updatedAt: string } } | { ok: false; code: string; detail?: string };
const actions = vi.hoisted(() => ({ saveCityPageAction: vi.fn(async (..._args: unknown[]): Promise<Result> => ({ ok: true, value: { updatedAt: "2026-12-18T06:00:00.000Z" } })) }));
vi.mock("@/lib/actions/admin-city-pages", () => actions);

const t = en.admin.seoPages;
const te = en.errors;
const props: CityPageEditorProps = {
  city: "begusarai",
  serviceId: "s1",
  serviceSlug: "ac-repair",
  initial: null,
  defaults: { titleEn: "AC Repair in Begusarai", titleHi: "बेगूसराय में AC", descriptionEn: "Default en", descriptionHi: "Default hi" },
  canPublish: true,
  t,
  te,
};

const box = (label: string, lang: "en" | "hi") => {
  const group = screen.getByRole("group", { name: label });
  return group.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[lang="${lang}"]`)!;
};
const save = async () => {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: t.save }));
  });
};

beforeEach(() => vi.clearAllMocks());

describe("CityPageEditor", () => {
  it("sends the whole page: intro, areas line by line, SEO, Published and the lock", async () => {
    render(<CityPageEditor {...props} />);
    expect(box(t.seoTitle, "en")).toHaveAttribute("placeholder", "AC Repair in Begusarai");
    fireEvent.change(box(t.introLabel, "en"), { target: { value: "Local intro" } });
    fireEvent.change(box(t.introLabel, "hi"), { target: { value: "लोकल" } });
    fireEvent.change(box(t.areasLabel, "en"), { target: { value: "Vishnupur\n\n Lohiya Nagar " } });
    fireEvent.change(box(t.areasLabel, "hi"), { target: { value: "विष्णुपुर" } });
    fireEvent.change(box(t.seoTitle, "en"), { target: { value: "AC fix" } });
    fireEvent.change(box(t.seoTitle, "hi"), { target: { value: "एसी" } });
    fireEvent.change(box(t.seoDescription, "en"), { target: { value: "D" } });
    fireEvent.change(box(t.seoDescription, "hi"), { target: { value: "डी" } });
    fireEvent.click(screen.getByRole("checkbox", { name: t.publishedLabel }));
    await save();
    expect(actions.saveCityPageAction).toHaveBeenCalledWith({
      city: "begusarai",
      serviceId: "s1",
      introEn: "Local intro",
      introHi: "लोकल",
      areas: { en: ["Vishnupur", "Lohiya Nagar"], hi: ["विष्णुपुर"] },
      seo: { titleEn: "AC fix", titleHi: "एसी", descriptionEn: "D", descriptionHi: "डी" },
      isPublished: true,
      loaded: null,
    });
    expect(screen.getByRole("status")).toHaveTextContent(t.saved);
    // The next save carries the new lock.
    await save();
    expect(actions.saveCityPageAction).toHaveBeenLastCalledWith(expect.objectContaining({ loaded: "2026-12-18T06:00:00.000Z" }));
  });

  it("starts from the saved row, counts characters and links the previews", () => {
    render(
      <CityPageEditor
        {...props}
        initial={{ introEn: "Hello", introHi: "", areas: { en: ["A", "B"], hi: [] }, seo: { titleEn: "x".repeat(61), titleHi: "", descriptionEn: "", descriptionHi: "" }, isPublished: true, updatedAt: "2026-12-17T00:00:00.000Z" }}
      />,
    );
    expect(box(t.introLabel, "en")).toHaveValue("Hello");
    expect(box(t.areasLabel, "en")).toHaveValue("A\nB");
    expect(screen.getByRole("checkbox", { name: t.publishedLabel })).toBeChecked();
    expect(box(t.seoTitle, "en")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByText("61/60")).toHaveClass("text-red-600");
    expect(screen.getByRole("link", { name: t.preview })).toHaveAttribute("href", "/api/cms/preview?path=/en/begusarai/ac-repair");
    expect(screen.getByRole("link", { name: t.previewHi })).toHaveAttribute("href", "/api/cms/preview?path=/hi/begusarai/ac-repair");
  });

  it("lists the publish problems by field, and other errors as one line", async () => {
    actions.saveCityPageAction.mockResolvedValueOnce({ ok: false, code: "CONTENT_INCOMPLETE", detail: "introEn,introHi:duplicate,unknown" });
    render(<CityPageEditor {...props} />);
    await save();
    expect(screen.getByRole("alert")).toHaveTextContent(t.incomplete);
    expect(screen.getByTestId("city-page-problems")).toHaveTextContent("Intro (English): 80–1000 characters");
    expect(screen.getByTestId("city-page-problems")).toHaveTextContent(t.fields["introHi:duplicate"]);
    expect(screen.getByTestId("city-page-problems")).toHaveTextContent("unknown");

    actions.saveCityPageAction.mockResolvedValueOnce({ ok: false, code: "CONTENT_CHANGED" });
    await save();
    expect(screen.getByRole("alert")).toHaveTextContent(te.CONTENT_CHANGED);
    actions.saveCityPageAction.mockResolvedValueOnce({ ok: false, code: "CONTENT_INCOMPLETE" });
    await save();
    expect(screen.getByRole("alert")).toHaveTextContent(te.CONTENT_INCOMPLETE);
  });

  it("network and server failures", async () => {
    render(<CityPageEditor {...props} />);
    actions.saveCityPageAction.mockRejectedValueOnce(new Error("offline"));
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    await save();
    expect(screen.getByRole("alert")).toHaveTextContent(te.network);
    online.mockReturnValue(true);
    actions.saveCityPageAction.mockRejectedValueOnce(new Error("500"));
    await save();
    expect(screen.getByRole("alert")).toHaveTextContent(te.generic);
    online.mockRestore();
  });

  it("without the publish right: Published is fixed, and a live page can't be changed", () => {
    const { unmount } = render(<CityPageEditor {...props} canPublish={false} />);
    expect(screen.getByRole("checkbox", { name: t.publishedLabel })).toBeDisabled();
    expect(screen.getByText(t.publishHint)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: t.save })).toBeEnabled();
    unmount();
    render(<CityPageEditor {...props} canPublish={false} initial={{ introEn: "", introHi: "", areas: { en: [], hi: [] }, seo: { titleEn: "", titleHi: "", descriptionEn: "", descriptionHi: "" }, isPublished: true, updatedAt: "x" }} />);
    expect(screen.getByRole("button", { name: t.save })).toBeDisabled();
  });

  it("field labels fill the limits; unknown codes stay as they are", () => {
    expect(cityFieldLabel("introHi", t)).toBe("Intro (Hindi): 80–1000 characters");
    expect(cityFieldLabel("seo.image", t)).toBe(t.fields["seo:image"]);
    expect(cityFieldLabel("nope", t)).toBe("nope");
  });
});

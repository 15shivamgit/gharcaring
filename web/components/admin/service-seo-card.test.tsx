import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import en from "@/messages/en.json";
import { EMPTY_SERVICE_SEO } from "@/lib/cms/service-seo";
import { ServiceSeoCard, type ServiceSeoCardProps } from "./service-seo-card";

// P8-T07 + AC-T14 (09 §7.3): a service page's search texts and share image (the `seo` block).

type Result = { ok: true; value: unknown } | { ok: false; code: string; detail?: string };
const actions = vi.hoisted(() => ({
  saveBlockDraftAction: vi.fn(async (..._args: unknown[]): Promise<Result> => ({ ok: true, value: { id: "b1", updatedAt: "2026-12-18T06:00:00.000Z" } })),
  publishBlocksAction: vi.fn(async (..._args: unknown[]): Promise<Result> => ({ ok: true, value: 1 })),
}));
vi.mock("@/lib/actions/admin-cms", () => actions);

const t = en.admin.seoPages;
const te = en.errors;
const props: ServiceSeoCardProps = {
  slug: "ac-repair",
  name: "AC Repair",
  defaults: { titleEn: "AC Repair", titleHi: "एसी रिपेयर", descriptionEn: "Cooling", descriptionHi: "ठंडक" },
  initial: EMPTY_SERVICE_SEO,
  loaded: null,
  state: "default",
  media: [{ id: "m1", name: "ac.webp", width: 1200, height: 630, altEn: "AC" }],
  libraryHref: "/en/admin/website/media",
  canPublish: true,
  t,
  te,
};

const box = (label: string, lang: "en" | "hi") => screen.getByRole("group", { name: label }).querySelector<HTMLInputElement>(`[lang="${lang}"]`)!;
const click = async (name: string) => {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name }));
  });
};

beforeEach(() => vi.clearAllMocks());

describe("ServiceSeoCard", () => {
  it("Save draft writes the seo block of service:<slug> with the lock", async () => {
    render(<ServiceSeoCard {...props} />);
    expect(screen.getByText(t.state.default)).toBeInTheDocument();
    expect(box(t.seoTitle, "hi")).toHaveAttribute("placeholder", "एसी रिपेयर");
    fireEvent.change(box(t.seoTitle, "en"), { target: { value: "AC repair at home" } });
    fireEvent.change(box(t.seoTitle, "hi"), { target: { value: "घर पर एसी रिपेयर" } });
    fireEvent.change(box(t.seoDescription, "en"), { target: { value: "D" } });
    fireEvent.change(box(t.seoDescription, "hi"), { target: { value: "डी" } });
    fireEvent.change(screen.getByLabelText(t.shareImage), { target: { value: "m1" } });
    await click(t.saveDraft);
    expect(actions.saveBlockDraftAction).toHaveBeenCalledWith({
      page: "service:ac-repair",
      type: "seo",
      content: { sort: 0, visible: true, data: { titleEn: "AC repair at home", titleHi: "घर पर एसी रिपेयर", descriptionEn: "D", descriptionHi: "डी", imageId: "m1" } },
      loaded: null,
    });
    expect(actions.publishBlocksAction).not.toHaveBeenCalled();
    expect(screen.getByRole("status")).toHaveTextContent(t.saved);
    expect(screen.getByText(t.state.draft)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: t.libraryLink })).toHaveAttribute("href", "/en/admin/website/media");
  });

  it("Publish saves, then publishes the page", async () => {
    render(<ServiceSeoCard {...props} loaded="2026-12-17T00:00:00.000Z" state="draft" />);
    await click(t.publish);
    expect(actions.saveBlockDraftAction).toHaveBeenCalledWith(expect.objectContaining({ loaded: "2026-12-17T00:00:00.000Z" }));
    expect(actions.publishBlocksAction).toHaveBeenCalledWith("service:ac-repair");
    expect(screen.getByRole("status")).toHaveTextContent(t.publishedDone);
    expect(screen.getByText(t.state.published)).toBeInTheDocument();

    actions.publishBlocksAction.mockResolvedValueOnce({ ok: true, value: 0 });
    await click(t.publish);
    expect(screen.getByRole("status")).toHaveTextContent(t.noChanges);
    expect(actions.saveBlockDraftAction).toHaveBeenLastCalledWith(expect.objectContaining({ loaded: "2026-12-18T06:00:00.000Z" }));
  });

  it("shows problems by field, and other errors", async () => {
    render(<ServiceSeoCard {...props} />);
    actions.publishBlocksAction.mockResolvedValueOnce({ ok: false, code: "CONTENT_INCOMPLETE", detail: "seo.title,seo.image" });
    await click(t.publish);
    expect(screen.getByTestId("service-seo-problems-ac-repair")).toHaveTextContent(t.fields["seo:title"]);
    expect(screen.getByTestId("service-seo-problems-ac-repair")).toHaveTextContent(t.fields["seo:image"]);

    actions.saveBlockDraftAction.mockResolvedValueOnce({ ok: false, code: "CONTENT_CHANGED" });
    await click(t.saveDraft);
    expect(screen.getByRole("alert")).toHaveTextContent(te.CONTENT_CHANGED);
    expect(actions.publishBlocksAction).toHaveBeenCalledTimes(1);

    actions.saveBlockDraftAction.mockRejectedValueOnce(new Error("500"));
    await click(t.saveDraft);
    expect(screen.getByRole("alert")).toHaveTextContent(te.generic);
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    actions.saveBlockDraftAction.mockRejectedValueOnce(new Error("offline"));
    await click(t.saveDraft);
    expect(screen.getByRole("alert")).toHaveTextContent(te.network);
    online.mockRestore();

    // A refused save with a reason, and a refused publish without one.
    actions.saveBlockDraftAction.mockResolvedValueOnce({ ok: false, code: "VALIDATION", detail: "titleEn: too long" });
    await click(t.saveDraft);
    expect(screen.getByRole("alert")).toHaveTextContent(te.VALIDATION);
    actions.publishBlocksAction.mockResolvedValueOnce({ ok: false, code: "FORBIDDEN" });
    await click(t.publish);
    expect(screen.getByRole("alert")).toHaveTextContent(te.FORBIDDEN);
  });

  it("without the publish right there is no Publish button", () => {
    render(<ServiceSeoCard {...props} canPublish={false} initial={{ ...EMPTY_SERVICE_SEO, titleEn: "Saved" }} state="published" />);
    expect(screen.queryByRole("button", { name: t.publish })).toBeNull();
    expect(box(t.seoTitle, "en")).toHaveValue("Saved");
    expect(screen.getByText(t.state.published)).toBeInTheDocument();
  });
});

import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import en from "@/messages/en.json";
import { MEDIA_MAX_BYTES } from "@/lib/files/limits";
import { MediaGrid, MediaUpload, type MediaCard } from "./media-library";

// AC-T09 (09 §7.1): the media library — upload, cards with size and uses, details, delete.

type Result = { ok: true; value?: unknown } | { ok: false; code: string };
const actions = vi.hoisted(() => ({
  uploadMediaAction: vi.fn(async (_form: FormData): Promise<Result> => ({ ok: true, value: { id: "m1", width: 10, height: 10 } })),
  updateMediaAction: vi.fn(async (..._args: unknown[]): Promise<Result> => ({ ok: true })),
  deleteMediaAction: vi.fn(async (..._args: unknown[]): Promise<Result> => ({ ok: true })),
}));
vi.mock("@/lib/actions/admin-cms", () => actions);
const compress = vi.hoisted(() => {
  class ImageTooLargeError extends Error {}
  return { ImageTooLargeError, preparePhoto: vi.fn(async (_file: Blob, _max: number): Promise<Blob> => new Blob(["webp"], { type: "image/webp" })) };
});
vi.mock("@/lib/files/compress", () => compress);

const t = en.admin.media;
const te = en.errors;
const click = (name: string | RegExp, scope: HTMLElement = document.body) => act(async () => void fireEvent.click(within(scope).getByRole("button", { name })));
const pick = (file?: File) => act(async () => void fireEvent.change(screen.getByLabelText(t.upload), { target: { files: file ? [file] : [] } }));
const photo = () => new File(["raw"], "Living room AC.jpg", { type: "image/jpeg" });

const free: MediaCard = { id: "m-free", name: "Hero", width: 1600, height: 900, sizeBytes: 182_400, altEn: "", altHi: "", uses: [] };
const used: MediaCard = {
  id: "m-used",
  name: "Fridge",
  width: 800,
  height: 600,
  sizeBytes: 300,
  altEn: "A fridge",
  altHi: "फ्रिज",
  uses: [
    { kind: "block", name: "home · hero", live: true },
    { kind: "page", name: "about", live: false },
  ],
};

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

describe("MediaUpload", () => {
  it("the button opens the file picker; a picked photo is prepared (≤ 300 KB) and uploaded with its name", async () => {
    render(<MediaUpload t={t} te={te} />);
    const input = screen.getByLabelText(t.upload) as HTMLInputElement;
    const opened = vi.spyOn(input, "click");
    await click(t.upload);
    expect(opened).toHaveBeenCalled();
    await pick(photo());
    expect(compress.preparePhoto).toHaveBeenCalledWith(expect.any(File), MEDIA_MAX_BYTES);
    const form = actions.uploadMediaAction.mock.calls[0]![0];
    expect(form.get("name")).toBe("Living room AC.jpg");
    expect(form.get("file")).toBeInstanceOf(Blob);
    expect(screen.getByRole("status")).toHaveTextContent(t.uploaded);
    await pick();
    expect(actions.uploadMediaAction).toHaveBeenCalledTimes(1);
  });

  it("a refusal, a photo that can't be shrunk or read, and a failed request show their message", async () => {
    render(<MediaUpload t={t} te={te} />);
    actions.uploadMediaAction.mockResolvedValueOnce({ ok: false, code: "FILE_TYPE_NOT_ALLOWED" });
    await pick(photo());
    expect(screen.getByRole("alert")).toHaveTextContent(te.FILE_TYPE_NOT_ALLOWED);
    compress.preparePhoto.mockRejectedValueOnce(new compress.ImageTooLargeError());
    await pick(photo());
    expect(screen.getByRole("alert")).toHaveTextContent(te.FILE_TOO_LARGE);
    compress.preparePhoto.mockRejectedValueOnce(new Error("decode"));
    await pick(photo());
    expect(screen.getByRole("alert")).toHaveTextContent(te.FILE_TYPE_NOT_ALLOWED);
    actions.uploadMediaAction.mockRejectedValueOnce(new Error("offline"));
    await pick(photo());
    expect(screen.getByRole("alert")).toHaveTextContent(te.generic);
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
    actions.uploadMediaAction.mockRejectedValueOnce(new Error("offline"));
    await pick(photo());
    expect(screen.getByRole("alert")).toHaveTextContent(te.network);
  });

  it("shows that it is uploading", async () => {
    let finish: (r: Result) => void = () => {};
    actions.uploadMediaAction.mockImplementationOnce(() => new Promise<Result>((resolve) => (finish = resolve)));
    render(<MediaUpload t={t} te={te} />);
    await pick(photo());
    expect(screen.getByRole("button", { name: t.uploading })).toBeDisabled();
    await act(async () => finish({ ok: true }));
    expect(screen.getByRole("button", { name: t.upload })).toBeEnabled();
  });
});

describe("MediaGrid", () => {
  it("each image with its size, alt warning and where it is used; only unused images can be deleted", () => {
    render(<MediaGrid items={[free, used]} t={t} te={te} />);
    const [first, second] = within(screen.getByTestId("media-grid")).getAllByRole("listitem").filter((li) => li.hasAttribute("data-media"));
    // No alt text yet: a decorative image to screen readers.
    expect(first!.querySelector("img")).toHaveAttribute("src", "/api/files/m-free");
    expect(first).toHaveTextContent("1600×900 · 182 KB");
    expect(first).toHaveTextContent(t.missingAlt);
    expect(first).toHaveTextContent(t.notUsed);
    expect(within(first!).getByRole("button", { name: `${t.delete}: Hero` })).toBeEnabled();
    expect(within(second!).getByRole("img", { name: "A fridge" })).toBeInTheDocument();
    expect(second).toHaveTextContent("800×600 · 1 KB");
    expect(second).not.toHaveTextContent(t.missingAlt);
    const uses = within(second!).getByTestId("media-uses");
    expect(uses).toHaveTextContent(`${t.kinds.block}: home · hero (${t.live})`);
    expect(uses).toHaveTextContent(`${t.kinds.page}: about (${t.draftOnly})`);
    expect(within(second!).getByRole("button", { name: `${t.delete}: Fridge` })).toBeDisabled();
    expect(second).toHaveTextContent(t.inUse);
  });

  it("edits the name and alt texts", async () => {
    render(<MediaGrid items={[used]} t={t} te={te} />);
    await click(`${t.edit}: Fridge`);
    const dialog = screen.getByRole("dialog", { name: t.editTitle });
    expect(within(dialog).getByLabelText(t.name)).toHaveValue("Fridge");
    fireEvent.change(within(dialog).getByLabelText(new RegExp(t.altEn.replace(/[()]/g, "\\$&"))), { target: { value: "A steel fridge" } });
    actions.updateMediaAction.mockResolvedValueOnce({ ok: false, code: "VALIDATION" });
    await click(t.save, dialog);
    expect(within(dialog).getByRole("alert")).toHaveTextContent(te.VALIDATION);
    await click(t.save, dialog);
    expect(actions.updateMediaAction).toHaveBeenLastCalledWith("m-used", { name: "Fridge", altEn: "A steel fridge", altHi: "फ्रिज" });
    expect(within(dialog).getByRole("status")).toHaveTextContent(t.saved);
    await click(t.close, dialog);
    await click(`${t.edit}: Fridge`);
    expect(within(dialog).queryByRole("status")).toBeNull();
  });

  it("asks before deleting; Keep it does nothing; a refusal shows; then it deletes", async () => {
    render(<MediaGrid items={[free]} t={t} te={te} />);
    await click(`${t.delete}: Hero`);
    const dialog = screen.getByRole("dialog", { name: t.deleteTitle });
    await click(t.keep, dialog);
    expect(dialog).not.toHaveAttribute("open");
    await click(`${t.delete}: Hero`);
    actions.deleteMediaAction.mockResolvedValueOnce({ ok: false, code: "MEDIA_IN_USE" });
    await click(t.confirmDelete, dialog);
    expect(within(dialog).getByRole("alert")).toHaveTextContent(te.MEDIA_IN_USE);
    await click(t.confirmDelete, dialog);
    expect(actions.deleteMediaAction).toHaveBeenLastCalledWith("m-free");
    expect(dialog).not.toHaveAttribute("open");
  });

  it("moving from one sheet to the other keeps the new one open", async () => {
    render(<MediaGrid items={[free]} t={t} te={te} />);
    await click(`${t.delete}: Hero`);
    await click(`${t.edit}: Hero`);
    expect(screen.getByRole("dialog", { name: t.editTitle })).toHaveAttribute("open");
    expect(screen.queryByRole("dialog", { name: t.deleteTitle })).toBeNull(); // closed
    await click(`${t.delete}: Hero`);
    expect(screen.getByRole("dialog", { name: t.deleteTitle })).toHaveAttribute("open");
    expect(screen.queryByRole("dialog", { name: t.editTitle })).toBeNull();
    await click(t.close, screen.getByRole("dialog", { name: t.deleteTitle }));
    expect(screen.queryByRole("dialog", { name: t.deleteTitle })).toBeNull();
  });

  it("spinners while saving or deleting", async () => {
    let finish: (r: Result) => void = () => {};
    actions.updateMediaAction.mockImplementationOnce(() => new Promise<Result>((resolve) => (finish = resolve)));
    actions.deleteMediaAction.mockImplementationOnce(() => new Promise<Result>((resolve) => (finish = resolve)));
    render(<MediaGrid items={[free]} t={t} te={te} />);
    await click(`${t.edit}: Hero`);
    await click(t.save);
    expect(screen.getByRole("button", { name: t.save })).toBeDisabled();
    await act(async () => finish({ ok: true }));
    await click(t.close, screen.getByRole("dialog", { name: t.editTitle }));
    await click(`${t.delete}: Hero`);
    await click(t.confirmDelete);
    expect(screen.getByRole("button", { name: t.confirmDelete })).toBeDisabled();
    await act(async () => finish({ ok: true }));
  });
});

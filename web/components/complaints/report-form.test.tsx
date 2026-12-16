import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import en from "@/messages/en.json";
import { PICKER_MAX_BYTES } from "@/lib/files/limits";
import { ReportForm } from "./report-form";

// P8-T03 (06 §15): "Report a problem" — category, what happened, up to 3 photos, one send.

type Result = { ok: true } | { ok: false; code: string; field?: string };
const actions = vi.hoisted(() => ({ raiseComplaintAction: vi.fn(async (_form: FormData): Promise<Result> => ({ ok: true })) }));
vi.mock("@/lib/actions/complaints", () => actions);
const router = vi.hoisted(() => ({ replace: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
const net = vi.hoisted(() => ({ offline: false }));
vi.mock("next/offline", () => ({ useOffline: () => net.offline }));
const compress = vi.hoisted(() => {
  class ImageTooLargeError extends Error {}
  return { ImageTooLargeError, preparePhoto: vi.fn(async (_file: Blob): Promise<Blob> => new Blob(["webp"], { type: "image/webp" })) };
});
vi.mock("@/lib/files/compress", () => compress);

const t = en.complaints;
const tb = en.book;
const te = en.errors;
const form = () => render(<ReportForm bookingId="b1" doneHref="/en/app/bookings/b1" t={t} tb={tb} te={te} />);
const send = () => act(async () => void fireEvent.click(screen.getByTestId("report-send")));
const write = (text: string) => fireEvent.change(screen.getByLabelText(t.descriptionLabel), { target: { value: text } });
const choose = (label: string) => fireEvent.click(screen.getByRole("radio", { name: label }));
const pick = (...files: File[]) => act(async () => void fireEvent.change(screen.getByLabelText(tb.addPhoto), { target: { files } }));
const photo = (name = "door.jpg", type = "image/jpeg") => new File(["raw"], name, { type });

let made = 0;
beforeEach(() => {
  vi.clearAllMocks();
  net.offline = false;
  made = 0;
  Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
  URL.createObjectURL = vi.fn(() => `blob:${++made}`);
  URL.revokeObjectURL = vi.fn();
});

describe("ReportForm", () => {
  it("asks for a category, then 10 characters, before sending anything", async () => {
    form();
    await send();
    expect(screen.getByRole("alert")).toHaveTextContent(t.errors.category);
    choose(t.categories.damage);
    expect(screen.queryByRole("alert")).toBeNull();
    write("too short");
    await send();
    expect(screen.getByRole("alert")).toHaveTextContent(t.errors.description);
    expect(screen.getByLabelText(t.descriptionLabel)).toHaveAttribute("aria-invalid", "true");
    expect(actions.raiseComplaintAction).not.toHaveBeenCalled();
    expect(screen.getByText("9 / 1000")).toBeInTheDocument();
  });

  it("sends category, text and the prepared photos once, then opens the booking with ?reported=1", async () => {
    form();
    choose(t.categories.damage);
    write("The door of the fridge got scratched.");
    await pick(photo(), photo("b.jpg"));
    expect(screen.getAllByTestId("complaint-photo")).toHaveLength(2);
    await send();
    const sent = actions.raiseComplaintAction.mock.calls[0]![0];
    expect(sent.get("bookingId")).toBe("b1");
    expect(sent.get("category")).toBe("damage");
    expect(sent.get("description")).toBe("The door of the fridge got scratched.");
    expect(sent.getAll("photos")).toHaveLength(2);
    expect(router.replace).toHaveBeenCalledWith("/en/app/bookings/b1?reported=1");
  });

  it("keeps at most 3 photos, removes one, and frees the previews when it leaves", async () => {
    const { unmount } = form();
    await pick(photo("1.jpg"), photo("2.jpg"), photo("3.jpg"), photo("4.jpg"));
    expect(screen.getAllByTestId("complaint-photo")).toHaveLength(3);
    expect(compress.preparePhoto).toHaveBeenCalledTimes(3);
    expect(screen.queryByLabelText(tb.addPhoto)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Remove photo 2" }));
    expect(screen.getAllByTestId("complaint-photo")).toHaveLength(2);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:2");
    await pick();
    await act(async () => void fireEvent.change(screen.getByLabelText(tb.addPhoto), { target: { files: null } }));
    expect(screen.getAllByTestId("complaint-photo")).toHaveLength(2);
    unmount();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:1");
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:3");
  });

  it("refuses non-images, huge files and photos that can't be read or shrunk", async () => {
    form();
    await pick(photo("a.pdf", "application/pdf"));
    expect(screen.getByRole("alert")).toHaveTextContent(tb.photoErrors.type);
    const huge = photo();
    Object.defineProperty(huge, "size", { value: PICKER_MAX_BYTES + 1 });
    await pick(huge);
    expect(screen.getByRole("alert")).toHaveTextContent(tb.photoErrors.tooLarge);
    compress.preparePhoto.mockRejectedValueOnce(new compress.ImageTooLargeError());
    await pick(photo());
    expect(screen.getByRole("alert")).toHaveTextContent(tb.photoErrors.tooLarge);
    compress.preparePhoto.mockRejectedValueOnce(new Error("decode"));
    await pick(photo());
    expect(screen.getByRole("alert")).toHaveTextContent(tb.photoErrors.failed);
    expect(screen.queryAllByTestId("complaint-photo")).toHaveLength(0);
  });

  it("a photo module that won't load counts as a failed photo", async () => {
    vi.resetModules();
    vi.doMock("@/lib/files/compress", () => {
      throw new Error("chunk");
    });
    const { ReportForm: Fresh } = await import("./report-form");
    render(<Fresh bookingId="b1" doneHref="/en/app/bookings/b1" t={t} tb={tb} te={te} />);
    await pick(photo());
    expect(screen.getByRole("alert")).toHaveTextContent(tb.photoErrors.failed);
    vi.doUnmock("@/lib/files/compress");
  });

  it("shows the server's answer: a field, a known code (and refreshes for the blocking ones), or the generic one", async () => {
    form();
    choose(t.categories.other);
    write("Something else went wrong here.");
    actions.raiseComplaintAction.mockResolvedValueOnce({ ok: false, code: "VALIDATION", field: "description" });
    await send();
    expect(screen.getByRole("alert")).toHaveTextContent(t.errors.description);
    actions.raiseComplaintAction.mockResolvedValueOnce({ ok: false, code: "COMPLAINT_EXISTS" });
    await send();
    expect(screen.getByRole("alert")).toHaveTextContent(te.COMPLAINT_EXISTS);
    expect(router.refresh).toHaveBeenCalledTimes(1);
    actions.raiseComplaintAction.mockResolvedValueOnce({ ok: false, code: "FILE_TOO_LARGE" });
    await send();
    expect(screen.getByRole("alert")).toHaveTextContent(te.FILE_TOO_LARGE);
    expect(router.refresh).toHaveBeenCalledTimes(1);
    actions.raiseComplaintAction.mockResolvedValueOnce({ ok: false, code: "SOMETHING_NEW" });
    await send();
    expect(screen.getByRole("alert")).toHaveTextContent(t.errors.failed);
    actions.raiseComplaintAction.mockRejectedValueOnce(new Error("down"));
    await send();
    expect(screen.getByRole("alert")).toHaveTextContent(t.errors.failed);
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
    actions.raiseComplaintAction.mockRejectedValueOnce(new Error("offline"));
    await send();
    expect(screen.getByRole("alert")).toHaveTextContent(te.network);
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("a second submit while sending is ignored", async () => {
    let answer: (r: Result) => void = () => {};
    actions.raiseComplaintAction.mockImplementationOnce(() => new Promise<Result>((resolve) => (answer = resolve)));
    form();
    choose(t.categories.quality);
    write("The AC still doesn't cool at all.");
    await send();
    await act(async () => void fireEvent.submit(screen.getByTestId("report-form")));
    expect(actions.raiseComplaintAction).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("report-send")).toHaveTextContent(t.sending);
    await act(async () => answer({ ok: true }));
    expect(router.replace).toHaveBeenCalledTimes(1);
  });

  it("can't send while offline", () => {
    net.offline = true;
    form();
    expect(screen.getByTestId("report-send")).toBeDisabled();
  });
});

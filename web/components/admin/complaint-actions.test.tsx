import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import en from "@/messages/en.json";
import { ComplaintActions } from "./complaint-actions";

// P8-T03 (06 §15): staff start, resolve with a note for the customer, reopen with a reason, notes.

type Result = { ok: true } | { ok: false; code: string };
const moveAction = vi.fn(async (_id: string, _move: "start" | "resolve" | "reopen", _note: string): Promise<Result> => ({ ok: true }));
const noteAction = vi.fn(async (_id: string, _note: string): Promise<Result> => ({ ok: true }));
const t = en.admin.cp;
const te = en.errors;
const actions = (status: "open" | "in_progress" | "resolved") =>
  render(<ComplaintActions complaintId="c1" status={status} moveAction={moveAction} noteAction={noteAction} t={t} te={te} />);
const click = (name: string) => act(async () => void fireEvent.click(screen.getByRole("button", { name })));
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

beforeEach(() => {
  vi.clearAllMocks();
  Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
});

describe("ComplaintActions", () => {
  it("open: Start, then the resolve note (10+ characters) and internal notes", async () => {
    actions("open");
    await click(t.start);
    expect(moveAction).toHaveBeenCalledWith("c1", "start", "");
    expect(screen.getByRole("status")).toHaveTextContent(t.started);
    expect(screen.getByRole("button", { name: t.resolve })).toBeDisabled();
    type(t.resolveLabel, "Short");
    expect(screen.getByRole("button", { name: t.resolve })).toBeDisabled();
    type(t.resolveLabel, "Refunded the visit fee.");
    expect(screen.getByText("23/1000")).toBeInTheDocument();
    await click(t.resolve);
    expect(moveAction).toHaveBeenLastCalledWith("c1", "resolve", "Refunded the visit fee.");
    expect(screen.getByRole("status")).toHaveTextContent(t.resolvedDone);
    expect(screen.getByLabelText(t.resolveLabel)).toHaveValue("");
    expect(screen.queryByRole("button", { name: t.reopen })).toBeNull();
  });

  it("in progress: no Start; a note is added and cleared", async () => {
    actions("in_progress");
    expect(screen.queryByRole("button", { name: t.start })).toBeNull();
    expect(screen.getByRole("button", { name: t.addNote })).toBeDisabled();
    type(t.noteLabel, "Called the customer");
    await click(t.addNote);
    expect(noteAction).toHaveBeenCalledWith("c1", "Called the customer");
    expect(screen.getByRole("status")).toHaveTextContent(t.noteAdded);
    expect(screen.getByLabelText(t.noteLabel)).toHaveValue("");
  });

  it("resolved: only Reopen with a reason; a refusal or a failed request shows the message", async () => {
    actions("resolved");
    expect(screen.queryByLabelText(t.resolveLabel)).toBeNull();
    type(t.reopenLabel, "Customer called again");
    moveAction.mockResolvedValueOnce({ ok: false, code: "INVALID_TRANSITION" });
    await click(t.reopen);
    expect(screen.getByRole("alert")).toHaveTextContent(te.INVALID_TRANSITION);
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByLabelText(t.reopenLabel)).toHaveValue("Customer called again");
    await click(t.reopen);
    expect(moveAction).toHaveBeenLastCalledWith("c1", "reopen", "Customer called again");
    expect(screen.getByRole("status")).toHaveTextContent(t.reopenedDone);
    type(t.noteLabel, "x");
    noteAction.mockRejectedValueOnce(new Error("down"));
    await click(t.addNote);
    expect(screen.getByRole("alert")).toHaveTextContent(te.generic);
  });

  it("a form with too little text doesn't send on Enter", async () => {
    actions("in_progress");
    await act(async () => void fireEvent.submit(screen.getByLabelText(t.resolveLabel).closest("form")!));
    expect(moveAction).not.toHaveBeenCalled();
  });
});

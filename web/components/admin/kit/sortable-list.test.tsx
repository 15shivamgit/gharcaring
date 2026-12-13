import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { moveItem, SortableList } from "./sortable-list";

// AC-T18: the reorderable list — Move up / Move down buttons and drag and drop.

describe("moveItem", () => {
  it("moves one item; the same place or out of range gives a copy", () => {
    expect(moveItem(["a", "b", "c"], 0, 2)).toEqual(["b", "c", "a"]);
    expect(moveItem(["a", "b", "c"], 2, 0)).toEqual(["c", "a", "b"]);
    const items = ["a", "b"];
    for (const [from, to] of [
      [1, 1],
      [-1, 0],
      [2, 0],
      [0, -1],
      [0, 2],
    ] as const) {
      const out = moveItem(items, from, to);
      expect(out).toEqual(items);
      expect(out).not.toBe(items);
    }
  });
});

function setup(disabled = false) {
  const onReorder = vi.fn();
  render(
    <SortableList
      items={["Alpha", "Beta", "Gamma"]}
      getId={(x) => x}
      onReorder={onReorder}
      renderItem={(x, i) => <span>{`${i + 1}. ${x}`}</span>}
      label="Slides"
      moveUpLabel={(x) => `Up: ${x}`}
      moveDownLabel={(x) => `Down: ${x}`}
      disabled={disabled}
      className="extra"
    />,
  );
  const item = (id: string) => document.querySelector(`[data-sortable-item="${id}"]`)!;
  return { onReorder, item };
}

const dataTransfer = () => ({ effectAllowed: "", setData: vi.fn(), getData: vi.fn() });

describe("SortableList", () => {
  it("lists the items and moves them with the arrows; the ends are off", () => {
    const { onReorder } = setup();
    expect(screen.getByRole("list", { name: "Slides" })).toHaveClass("extra");
    expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual(["1. Alpha", "2. Beta", "3. Gamma"]);
    expect(screen.getByRole("button", { name: "Up: Alpha" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Down: Gamma" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Up: Beta" }));
    expect(onReorder).toHaveBeenLastCalledWith(["Beta", "Alpha", "Gamma"]);
    fireEvent.click(screen.getByRole("button", { name: "Down: Beta" }));
    expect(onReorder).toHaveBeenLastCalledWith(["Alpha", "Gamma", "Beta"]);
  });

  it("drags one item onto another, marking the target while over it", () => {
    const { onReorder, item } = setup();
    const transfer = dataTransfer();
    fireEvent.dragStart(item("Gamma"), { dataTransfer: transfer });
    expect(transfer.effectAllowed).toBe("move");
    expect(item("Gamma")).toHaveClass("opacity-60");
    fireEvent.dragOver(item("Gamma"));
    expect(item("Gamma")).not.toHaveClass("border-navy-700");
    fireEvent.dragOver(item("Alpha"));
    expect(item("Alpha")).toHaveClass("border-navy-700");
    fireEvent.drop(item("Alpha"));
    expect(onReorder).toHaveBeenCalledWith(["Gamma", "Alpha", "Beta"]);
    expect(item("Alpha")).not.toHaveClass("border-navy-700");
  });

  it("a drop on itself, a drop with nothing dragged and a cancelled drag change nothing", () => {
    const { onReorder, item } = setup();
    fireEvent.dragStart(item("Beta"), { dataTransfer: dataTransfer() });
    fireEvent.drop(item("Beta"));
    fireEvent.dragOver(item("Alpha"));
    expect(item("Alpha")).not.toHaveClass("border-navy-700");
    fireEvent.drop(item("Alpha"));
    fireEvent.dragStart(item("Beta"), { dataTransfer: dataTransfer() });
    fireEvent.dragEnd(item("Beta"));
    expect(item("Beta")).not.toHaveClass("opacity-60");
    expect(onReorder).not.toHaveBeenCalled();
  });

  it("while disabled nothing moves", () => {
    const { onReorder, item } = setup(true);
    expect(item("Alpha")).toHaveAttribute("draggable", "false");
    for (const button of screen.getAllByRole("button")) expect(button).toBeDisabled();
    fireEvent.dragStart(item("Gamma"), { dataTransfer: dataTransfer() });
    fireEvent.drop(item("Alpha"));
    expect(onReorder).not.toHaveBeenCalled();
  });
});

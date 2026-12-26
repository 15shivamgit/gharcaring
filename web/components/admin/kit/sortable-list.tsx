"use client";

import { useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, GripVertical } from "lucide-react";
import { cn } from "@/lib/utils/cn";

/*
 * A reorderable list (AC-T18; pattern from Kratavo's sortable-list). Drag and drop on a computer,
 * and Move up / Move down buttons everywhere (keyboard, phone, screen readers), so reordering
 * never depends on dragging. The parent saves the new order.
 */

/** Moves one item to a new index; out of range or the same place gives an unchanged copy. */
export function moveItem<T>(items: readonly T[], from: number, to: number): T[] {
  if (from === to || from < 0 || from >= items.length || to < 0 || to >= items.length) return [...items];
  const next = [...items];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item!);
  return next;
}

export function SortableList<T>({
  items,
  getId,
  onReorder,
  renderItem,
  label,
  moveUpLabel,
  moveDownLabel,
  disabled = false,
  className,
}: {
  items: readonly T[];
  getId: (item: T) => string;
  onReorder: (items: T[]) => void;
  renderItem: (item: T, index: number) => ReactNode;
  /** The list's accessible name. */
  label: string;
  moveUpLabel: (item: T, index: number) => string;
  moveDownLabel: (item: T, index: number) => string;
  disabled?: boolean;
  className?: string;
}) {
  const [dragged, setDragged] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const reset = () => {
    setDragged(null);
    setOver(null);
  };
  const move = (from: number, to: number) => {
    // The arrows are off at the ends and a drop lands on an item, so `to` is always in range.
    if (!disabled && from !== to) onReorder(moveItem(items, from, to));
  };

  return (
    <ul aria-label={label} className={cn("space-y-2", className)}>
      {items.map((item, index) => (
        <li
          key={getId(item)}
          draggable={!disabled}
          onDragStart={(event) => {
            // A list inside an item (a menu's sub-items) keeps its drags to itself.
            event.stopPropagation();
            event.dataTransfer.effectAllowed = "move";
            setDragged(index);
          }}
          onDragOver={(event) => {
            event.preventDefault();
            setOver(index);
          }}
          onDragEnd={reset}
          onDrop={(event) => {
            event.preventDefault();
            event.stopPropagation();
            if (dragged !== null) move(dragged, index);
            reset();
          }}
          data-sortable-item={getId(item)}
          className={cn(
            "flex items-stretch gap-2 rounded-(--radius-lg) border border-border bg-surface p-2",
            over === index && dragged !== null && dragged !== index && "border-navy-700",
            dragged === index && "opacity-60",
          )}
        >
          <span aria-hidden="true" className="hidden cursor-grab items-center text-ink-subtle sm:flex">
            <GripVertical className="size-5" />
          </span>
          <div className="min-w-0 flex-1">{renderItem(item, index)}</div>
          <div className="flex flex-col justify-center gap-1 sm:flex-row sm:items-center">
            <button
              type="button"
              aria-label={moveUpLabel(item, index)}
              disabled={disabled || index === 0}
              onClick={() => move(index, index - 1)}
              className="grid size-9 place-items-center rounded-md border border-border text-navy-700 hover:bg-navy-50 disabled:opacity-30"
            >
              <ArrowUp aria-hidden="true" className="size-4" />
            </button>
            <button
              type="button"
              aria-label={moveDownLabel(item, index)}
              disabled={disabled || index === items.length - 1}
              onClick={() => move(index, index + 1)}
              className="grid size-9 place-items-center rounded-md border border-border text-navy-700 hover:bg-navy-50 disabled:opacity-30"
            >
              <ArrowDown aria-hidden="true" className="size-4" />
            </button>
          </div>
        </li>
      ))}
    </ul>
  );
}

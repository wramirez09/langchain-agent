"use client";

import { AlertTriangle, Check, PencilLine, Plus } from "lucide-react";
import { cn } from "@/utils/cn";
import type { ReviewItemState } from "@/lib/priorAuth/reviewItems";

/**
 * Status of the Patient(s) Medical History field, shown on its accordion row
 * so it reads with the row closed: amber while the latest report still asks
 * for details the history does not answer, green once the field has content
 * and nothing is outstanding, nothing for an empty field with no report.
 */
export function HistoryStatusBadge({
  outstanding,
  hasText,
}: {
  outstanding: number;
  hasText: boolean;
}) {
  if (outstanding > 0) {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-warning/30 bg-warning/10 px-2 py-0.5 text-[11px] font-semibold text-warning">
        <AlertTriangle size={11} strokeWidth={2} aria-hidden="true" />
        {outstanding} needed
      </span>
    );
  }
  if (hasText) {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-success/20 bg-success/10 px-2 py-0.5 text-[11px] font-semibold text-success">
        <Check size={11} strokeWidth={2.25} aria-hidden="true" />
        Added
      </span>
    );
  }
  return null;
}

const CHIP_STYLE: Record<ReviewItemState, string> = {
  open: "border-primary/25 bg-primary/10 text-primary hover:bg-primary/15",
  started: "border-primary/40 bg-card text-primary hover:bg-primary/10",
  done: "border-success/25 bg-success/10 text-success hover:bg-success/15",
};

const CHIP_ICON: Record<ReviewItemState, typeof Plus> = {
  open: Plus,
  started: PencilLine,
  done: Check,
};

const CHIP_HINT: Record<ReviewItemState, string> = {
  open: "add as a line",
  started: "added, type the detail",
  done: "answered",
};

/**
 * The latest report's missing items as chips under the history field. Tapping
 * an open chip adds `<item>: ` as a new line for the clinician to complete;
 * tapping one already in the text jumps to its line. A chip turns green only
 * once its line has a detail after it.
 */
export function ReviewItemChips({
  items,
  states,
  onSelect,
}: {
  items: readonly string[];
  states: readonly ReviewItemState[];
  onSelect: (index: number) => void;
}) {
  if (items.length === 0) return null;
  return (
    <div className="mt-3">
      <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
        The review asks for
      </p>
      <ul className="flex flex-wrap gap-1.5">
        {items.map((item, i) => {
          const state = states[i] ?? "open";
          const Icon = CHIP_ICON[state];
          return (
            <li key={item} className="min-w-0 max-w-full">
              <button
                type="button"
                onClick={() => onSelect(i)}
                aria-label={`${item} (${CHIP_HINT[state]})`}
                data-state={state}
                className={cn(
                  "inline-flex max-w-full items-start gap-1 rounded-full border px-2.5 py-1 text-left text-xs font-medium leading-snug transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  CHIP_STYLE[state],
                )}
              >
                <Icon
                  size={12}
                  strokeWidth={2}
                  aria-hidden="true"
                  className="mt-[2px] shrink-0"
                />
                <span className="min-w-0">{item}</span>
              </button>
            </li>
          );
        })}
      </ul>
      <p className="mt-2 text-xs text-muted-foreground">
        Tap one to add it as a line, then type the detail after the colon.
      </p>
    </div>
  );
}

"use client";

import { AlertTriangle, Check } from "lucide-react";

/**
 * A field's status beside its label: amber "N needed" while the latest
 * report asks for details the field does not answer yet, green "Added" once
 * it is done, nothing otherwise. Diagnosis counts the review items; Patient(s)
 * Medical History shows Added when it has text, readable with its row closed.
 */
export function StatusBadge({
  outstanding,
  done,
}: {
  outstanding: number;
  done: boolean;
}) {
  if (outstanding > 0) {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-warning/30 bg-warning/10 px-2 py-0.5 text-[11px] font-semibold text-warning">
        <AlertTriangle size={11} strokeWidth={2} aria-hidden="true" />
        {outstanding} needed
      </span>
    );
  }
  if (done) {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-success/20 bg-success/10 px-2 py-0.5 text-[11px] font-semibold text-success">
        <Check size={11} strokeWidth={2.25} aria-hidden="true" />
        Added
      </span>
    );
  }
  return null;
}

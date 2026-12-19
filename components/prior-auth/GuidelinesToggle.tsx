"use client";

import { useId } from "react";
import { cn } from "@/utils/cn";
import { type SelectOption } from "@/data/selectOptions";

/** One line under the toggle saying what the choice screens against. */
const GUIDELINE_HELP: Record<string, string> = {
  Medicare: "Uses CMS NCDs and LCDs.",
  Commercial: "Uses private payer medical policies.",
};
const NO_CHOICE_HELP = "Choose the coverage rules to screen against.";

interface GuidelinesToggleProps {
  options: SelectOption[];
  value: string;
  onChange: (value: string) => void;
  /** id of the visible label, for the radiogroup's accessible name */
  labelledBy?: string;
}

/**
 * Guidelines as a segmented control instead of a dropdown: there are two
 * choices, both always worth seeing, and the choice decides whether State
 * applies.
 *
 * Built on native radios, so arrow keys, Tab and screen readers behave the way
 * a single-choice group should with no key handling here. Starts with nothing
 * selected, like the select it replaces: Generate stays disabled until the
 * clinician picks.
 */
export function GuidelinesToggle({
  options,
  value,
  onChange,
  labelledBy,
}: GuidelinesToggleProps) {
  const name = useId();
  const helpId = `${name}-help`;
  const help = GUIDELINE_HELP[value] ?? (value ? "" : NO_CHOICE_HELP);

  return (
    <div>
      <div
        role="radiogroup"
        aria-labelledby={labelledBy}
        aria-describedby={help ? helpId : undefined}
        className="flex h-9 w-full rounded-lg border border-border bg-muted p-[3px]"
      >
        {options.map((opt) => {
          const checked = opt.value === value;
          const disabled = Boolean(opt.disabled || opt.isdisabled);
          return (
            <label
              key={opt.value}
              className={cn(
                "relative flex min-w-0 flex-1 cursor-pointer select-none items-center justify-center whitespace-nowrap rounded-md px-2.5 text-[13px] font-medium transition-colors",
                // Tailwind 3.3 has no `has-*` variant; the arbitrary form works.
                "[&:has(:focus-visible)]:ring-2 [&:has(:focus-visible)]:ring-ring",
                checked
                  ? "bg-card text-primary shadow-sm ring-1 ring-primary/20"
                  : "text-muted-foreground hover:text-foreground",
                disabled &&
                  "cursor-not-allowed opacity-50 hover:text-muted-foreground",
              )}
            >
              <input
                type="radio"
                name={name}
                value={opt.value}
                checked={checked}
                disabled={disabled}
                onChange={() => onChange(opt.value)}
                className="sr-only"
              />
              {opt.label}
            </label>
          );
        })}
      </div>
      {help ? (
        <p id={helpId} className="mt-1 text-xs text-muted-foreground">
          {help}
        </p>
      ) : null}
    </div>
  );
}

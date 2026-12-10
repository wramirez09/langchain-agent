"use client";

import React from "react";
import { FIELD_ICONS, type FieldIconKey } from "@/components/prior-auth/fieldIcons";
import { data as stateData } from "@/app/agents/metaData/states";

/**
 * Pieces shared by the two places the request form renders: the sidebar
 * fly-out (PriorAuthFormPanel) and the A2UI surface the assistant shows in the
 * chat (components/a2ui). Keeping them here means both forms look and behave
 * the same.
 */

export function FieldIcon({ field }: { field: FieldIconKey }) {
  const { Icon, color } = FIELD_ICONS[field];
  return (
    <Icon
      size={13}
      strokeWidth={1}
      className="field-icon"
      style={{ "--field-icon": color } as React.CSSProperties}
    />
  );
}

export const stateOptions = stateData.map((s) => ({ value: s.description, label: s.description }));

// react-select paints through emotion, so the Tailwind tokens never reach it.
// CSS custom properties do resolve inside these style objects, so the control
// follows the theme with no JS theme detection and no re-render on switch.
// The surface keys matter: without an explicit backgroundColor, react-select
// falls back to its own white and the control stays light on Theme B.
export const selectStyles = {
  control: (base: any, state: any) => ({
    ...base,
    minHeight: "36px",
    fontSize: "14px",
    backgroundColor: "hsl(var(--card))",
    borderColor: state.isFocused ? "hsl(var(--ring))" : "hsl(var(--border))",
    borderRadius: "8px",
    color: "hsl(var(--foreground))",
    boxShadow: state.isFocused ? "0 0 0 1px hsl(var(--ring))" : "none",
    "&:hover": { borderColor: "hsl(var(--primary) / 0.5)" },
  }),
  placeholder: (base: any) => ({ ...base, color: "hsl(var(--muted-foreground))" }),
  // globals.css forces <input> to 16px !important, but react-select sizes the input from a
  // hidden copy of the text at the control's 14px, so typed text outgrew its box and
  // scrolled left. Measure at 16px and let the input fill the row.
  input: (base: any) => ({
    ...base,
    color: "hsl(var(--foreground))",
    fontSize: "16px",
    gridTemplateColumns: "0 1fr",
  }),
  singleValue: (base: any) => ({ ...base, color: "hsl(var(--foreground))" }),
  multiValue: (base: any) => ({ ...base, backgroundColor: "hsl(var(--muted))" }),
  multiValueLabel: (base: any) => ({ ...base, color: "hsl(var(--foreground))" }),
  menu: (base: any) => ({
    ...base,
    borderRadius: "8px",
    overflow: "hidden",
    backgroundColor: "hsl(var(--popover))",
    border: "1px solid hsl(var(--border))",
  }),
  option: (base: any, state: any) => ({
    ...base,
    backgroundColor: state.isSelected
      ? "hsl(var(--primary))"
      : state.isFocused
        ? "hsl(var(--accent))"
        : "transparent",
    color: state.isSelected
      ? "hsl(var(--primary-foreground))"
      : "hsl(var(--popover-foreground))",
  }),
  dropdownIndicator: (base: any) => ({ ...base, color: "hsl(var(--muted-foreground))" }),
  clearIndicator: (base: any) => ({ ...base, color: "hsl(var(--muted-foreground))" }),
  indicatorSeparator: (base: any) => ({ ...base, backgroundColor: "hsl(var(--border))" }),
};

/** The State select dims and locks while it does not apply (Commercial). */
export function disabledSelectStyles(disabled: boolean) {
  return {
    ...selectStyles,
    control: (base: any, state: any) => ({
      ...selectStyles.control(base, state),
      opacity: disabled ? 0.5 : 1,
      cursor: disabled ? "not-allowed" : "default",
    }),
  };
}

/** Shared classes for the plain inputs, so both forms match. */
export const inputClass =
  "h-9 bg-card border-primary/20 text-foreground focus-visible:ring-primary/30 focus-visible:border-primary/40";
export const textareaClass =
  "min-h-[100px] max-h-[200px] resize-y bg-card border-primary/20 text-foreground focus-visible:ring-primary/30";
export const labelClass = "flex items-center gap-1.5 text-xs text-foreground-soft mb-1.5";

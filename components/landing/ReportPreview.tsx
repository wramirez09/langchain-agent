import { FileDown, MessageCircle } from "lucide-react";
import { cn } from "@/utils/cn";
import { WindowDots, mono } from "./shared";

/**
 * The hero's sample readiness report. Fictional, labelled "Sample", and
 * carries no patient identifiers. Always dark, in both themes.
 */

const label = "nd-eyebrow text-[#60a5fa]";
const panelMuted = "text-[rgba(240,244,255,0.62)]";

type Row = { text: string; ok: boolean; badge: string };

const CRITERIA: Row[] = [
  { text: "Radicular symptoms documented", ok: true, badge: "Met" },
  { text: "Six weeks of failed conservative therapy", ok: true, badge: "Met" },
  { text: "Neurological deficit on exam", ok: false, badge: "Not met" },
];

const DOCUMENTATION: Row[] = [
  { text: "Symptom onset and duration", ok: true, badge: "Provided" },
  { text: "PT and medication history", ok: true, badge: "Provided" },
  {
    text: "Strength, reflex and straight-leg-raise findings",
    ok: false,
    badge: "Missing",
  },
];

function Checklist({ rows }: { rows: Row[] }) {
  return (
    <ul className="m-0 mt-2.5 list-none p-0">
      {rows.map((row, i) => (
        <li
          key={row.text}
          className={cn(
            "flex items-start justify-between gap-3.5 py-[11px]",
            i === rows.length - 1
              ? "pb-0"
              : "border-b border-[rgba(255,255,255,0.07)]",
          )}
        >
          <span className="flex gap-2.5 text-sm leading-[1.5]">
            <span
              aria-hidden="true"
              className={cn(
                "font-bold",
                row.ok ? "text-[#4ade80]" : "text-[#fbbf24]",
              )}
            >
              {row.ok ? "✓" : "⚠"}
            </span>
            {row.text}
          </span>
          <span
            className={cn(
              "flex-shrink-0 rounded-full px-[9px] py-0.5 text-xs font-semibold leading-[1.6]",
              row.ok
                ? "bg-[rgba(74,222,128,0.12)] text-[#4ade80]"
                : "bg-[rgba(251,191,36,0.12)] text-[#fbbf24]",
            )}
          >
            {row.badge}
          </span>
        </li>
      ))}
    </ul>
  );
}

const codeTag = cn(
  "rounded-md bg-[rgba(59,130,246,0.16)] px-[9px] py-1 text-xs font-semibold text-[#93c5fd]",
  mono,
);
const plainTag =
  "rounded-md bg-[rgba(255,255,255,0.06)] px-[9px] py-1 text-xs font-medium text-[rgba(240,244,255,0.78)]";
const actionChip =
  "inline-flex items-center gap-[7px] rounded-lg border border-[rgba(255,255,255,0.1)] bg-[rgba(255,255,255,0.04)] px-3 py-[7px] text-[12.5px] font-semibold text-[#f0f4ff]";

export function ReportPreview() {
  return (
    <figure
      aria-label="Sample readiness report for a lumbar MRI request"
      className="relative mx-auto mb-0 mt-16 max-w-[980px] text-left"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-[60px] -left-20 -right-20 -top-[60px] bg-[radial-gradient(ellipse_at_50%_45%,var(--nd-glow)_0%,transparent_70%)]"
      />
      <div className="relative overflow-hidden rounded-2xl border border-[rgba(255,255,255,0.08)] bg-[#0b0f19] text-[#f0f4ff] [box-shadow:var(--nd-panel-shadow)]">
        <div className="flex items-center gap-2 border-b border-[rgba(255,255,255,0.07)] bg-[rgba(255,255,255,0.03)] px-4 py-3">
          <WindowDots />
          <span className="ml-2 truncate text-[12.5px] text-[rgba(240,244,255,0.6)]">
            NoteDoctor.AI — Readiness report
          </span>
          <span
            className={cn(
              "ml-auto rounded-md bg-[rgba(255,255,255,0.08)] px-2 py-[3px] text-[11px] font-semibold text-[#f0f4ff]",
              mono,
            )}
          >
            Sample
          </span>
        </div>

        <div className="grid grid-cols-1 gap-px bg-[rgba(255,255,255,0.07)] md:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-6 bg-[#0b0f19] px-6 py-7 sm:px-[30px]">
            <div>
              <div className={label}>Request overview</div>
              <div className="mt-2.5 text-xl font-bold leading-[1.3] tracking-[-0.01em]">
                MRI lumbar spine without contrast
              </div>
              <div className="mt-3.5 flex flex-wrap gap-2">
                <span className={codeTag}>CPT 72148</span>
                <span className={codeTag}>ICD-10 M54.16</span>
                <span className={plainTag}>Commercial PPO</span>
                <span className={plainTag}>Texas</span>
              </div>
            </div>
            <div>
              <div className={label}>Prior authorization</div>
              <div className="mt-3 inline-flex items-center gap-[7px] rounded-full border border-[rgba(251,191,36,0.3)] bg-[rgba(251,191,36,0.12)] px-3 py-1 text-[13px] font-bold leading-[1.5] text-[#fbbf24]">
                ⚠ Required
              </div>
              <p className={cn("m-0 mt-3 text-sm leading-[1.65]", panelMuted)}>
                Advanced imaging of the lumbar spine needs approval under this
                plan&apos;s imaging guideline.
              </p>
            </div>
            <div className="rounded-xl border border-[rgba(255,255,255,0.07)] bg-[rgba(255,255,255,0.03)] px-[18px] py-4">
              <div aria-hidden="true" className="flex gap-1.5">
                <span className="h-1.5 flex-1 rounded-[3px] bg-[#4ade80]" />
                <span className="h-1.5 flex-1 rounded-[3px] bg-[#4ade80]" />
                <span className="h-1.5 flex-1 rounded-[3px] bg-[#fbbf24]" />
              </div>
              <div className="mt-3 text-sm font-bold leading-[1.5]">
                2 of 3 criteria met
              </div>
              <div
                className={cn("mt-1 text-[13.5px] leading-[1.6]", panelMuted)}
              >
                Add the neurological exam findings, then submit.
              </div>
            </div>
          </div>

          <div className="flex min-w-0 flex-col gap-6 bg-[#0b0f19] px-6 py-7 sm:px-[30px]">
            <div>
              <div className={label}>Medical necessity criteria</div>
              <Checklist rows={CRITERIA} />
            </div>
            <div>
              <div className={label}>Required documentation</div>
              <Checklist rows={DOCUMENTATION} />
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[rgba(255,255,255,0.07)] bg-[rgba(255,255,255,0.02)] px-6 py-3.5 sm:px-[30px]">
          <span className="text-[12.5px] text-[rgba(240,244,255,0.6)]">
            4 identifiers removed before screening
          </span>
          <div className="flex flex-wrap gap-2">
            <span className={actionChip}>
              <MessageCircle size={14} strokeWidth={1.8} aria-hidden="true" />
              Ask a follow-up
            </span>
            <span className={actionChip}>
              <FileDown size={14} strokeWidth={1.8} aria-hidden="true" />
              Export PDF
            </span>
          </div>
        </div>
      </div>
    </figure>
  );
}

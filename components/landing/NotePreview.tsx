import { Check } from "lucide-react";
import { cn } from "@/utils/cn";
import { WindowDots, mono } from "./shared";

/**
 * A clinical note after in-browser redaction. `[NAME]`, `[DATE]` and `[MRN]`
 * are the real placeholders `lib/phi/redact.ts` writes. Always dark.
 */

function Redacted({ children }: { children: string }) {
  return (
    <span className="rounded px-[5px] py-px font-semibold text-[#93c5fd] bg-[rgba(59,130,246,0.2)]">
      {children}
    </span>
  );
}

export function NotePreview() {
  return (
    <figure
      aria-label="A clinical note with identifiers redacted in the browser"
      className="relative m-0 overflow-hidden rounded-xl border border-[rgba(255,255,255,0.08)] bg-[#0b0f19] text-[#f0f4ff]"
    >
      <div className="flex items-center gap-2 border-b border-[rgba(255,255,255,0.07)] bg-[rgba(255,255,255,0.03)] px-3.5 py-[11px]">
        <WindowDots />
        <span
          className={cn(
            "ml-2 truncate text-xs text-[rgba(240,244,255,0.6)]",
            mono,
          )}
        >
          clinical-note.pdf
        </span>
        <span className="ml-auto whitespace-nowrap rounded-md bg-[rgba(74,222,128,0.12)] px-2 py-[3px] text-[11.5px] font-semibold text-[#4ade80]">
          ✓ Redacted on this device
        </span>
      </div>
      <div
        className={cn(
          "p-5 text-[12.5px] leading-[1.8] text-[rgba(240,244,255,0.86)]",
          mono,
        )}
      >
        <div>
          Patient: <Redacted>[NAME]</Redacted> · DOB:{" "}
          <Redacted>[DATE]</Redacted>
        </div>
        <div>
          MRN: <Redacted>[MRN]</Redacted> · Seen: <Redacted>[DATE]</Redacted>
        </div>
        <div className="mt-3">
          54-year-old with low back pain radiating to the left leg for 8 weeks.
          Completed 6 weeks of PT and naproxen without relief. Numbness along
          the lateral calf.
        </div>
        <div className="mt-3">
          Requesting MRI lumbar spine without contrast.
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[rgba(255,255,255,0.07)] bg-[rgba(255,255,255,0.03)] px-5 py-3.5">
        <span className="flex items-center gap-2.5 text-[13px] text-[rgba(240,244,255,0.75)]">
          <span
            aria-hidden="true"
            className="inline-flex h-4 w-4 items-center justify-center rounded bg-[#2563eb] text-white"
          >
            <Check size={10} strokeWidth={3} />
          </span>
          I&apos;ve reviewed the 4 redactions
        </span>
        <span className="rounded-lg bg-[#2563eb] px-3.5 py-2 text-[13px] font-semibold text-white">
          Screen note →
        </span>
      </div>
    </figure>
  );
}

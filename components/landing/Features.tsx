import {
  ClipboardCheck,
  FileDown,
  Hash,
  Layers,
  MessageCircle,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/utils/cn";
import { SectionIntro, accent, border, muted } from "./shared";

const FEATURES: { icon: LucideIcon; title: string; body: string }[] = [
  {
    icon: Layers,
    title: "Medicare and Commercial Criteria",
    body: "Medicare NCDs and LCDs and commercial payer guidelines in one search — no more digging through policy PDFs.",
  },
  {
    icon: ClipboardCheck,
    title: "Documentation Gap Detection",
    body: "Every criterion marked met or not met, with the exact documentation still missing.",
  },
  {
    icon: TriangleAlert,
    title: "Denial Risk Flags",
    body: "See what's likely to trigger a denial while there's still time to fix it.",
  },
  {
    icon: Hash,
    title: "Likely Codes",
    body: "Suggested CPT/HCPCS and ICD-10 options from the note, so the request matches the record.",
  },
  {
    icon: MessageCircle,
    title: "Follow-Up Questions",
    body: "Ask about the case in plain language, with answers grounded in the note and the payer policy.",
  },
  {
    icon: FileDown,
    title: "PDF Export",
    body: "Save a clean copy of the report for your team and your records.",
  },
];

export function Features() {
  return (
    <section
      id="features"
      className="scroll-mt-[88px] bg-[var(--nd-bg2)] px-6 py-24"
    >
      <div className="mx-auto max-w-[1100px]">
        <SectionIntro
          eyebrow="Why NoteDoctor.AI"
          title="Built to Keep Physicians Focused on Care"
          lead="Everything the payer will look for, in one report — before the request goes out."
        />
        <div
          className={cn(
            "mt-14 grid grid-cols-1 gap-px overflow-hidden rounded-2xl border bg-[var(--nd-border)] md:grid-cols-2 lg:grid-cols-3",
            border,
          )}
        >
          {FEATURES.map(({ icon: Icon, title, body }) => (
            <div key={title} className="bg-[var(--nd-card)] p-8 sm:p-9">
              <div
                aria-hidden="true"
                className={cn(
                  "mb-6 flex h-12 w-12 items-center justify-center rounded-xl border border-[color:var(--nd-blue-border)] bg-[var(--nd-blue-dim)]",
                  accent,
                )}
              >
                <Icon size={22} strokeWidth={1.8} />
              </div>
              <h3 className="m-0 mb-3 text-lg font-bold leading-[1.35] tracking-[-0.01em]">
                {title}
              </h3>
              <p className={cn("m-0 text-sm leading-[1.65]", muted)}>{body}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

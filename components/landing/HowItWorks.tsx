import { cn } from "@/utils/cn";
import { NotePreview } from "./NotePreview";
import { SectionIntro, accent, border, muted } from "./shared";

const STEPS = [
  {
    title: "Add the request",
    body: "Attach a clinical note as a PDF or text file, or enter the CPT/HCPCS and ICD-10 codes, payer and state.",
  },
  {
    title: "Identifiers stay on your device",
    body: "Names, dates and record numbers are removed in your browser, and you confirm the redactions before anything is sent.",
  },
  {
    title: "Screened against the right policy",
    body: "NoteDoctor.AI finds the criteria that govern the request — Medicare NCDs and LCDs or commercial guidelines — and checks your documentation against them.",
  },
  {
    title: "Get a readiness report",
    body: "See whether prior auth is required, which criteria are met and what to document. Ask follow-up questions or export a PDF.",
  },
];

export function HowItWorks() {
  return (
    <section id="how" className="scroll-mt-[88px] px-6 py-24">
      <div className="mx-auto grid max-w-[1100px] grid-cols-1 items-center gap-16 lg:grid-cols-2">
        <div className="min-w-0">
          <SectionIntro
            eyebrow="How It Works"
            title="From Clinical Note to Clear Answer"
            lead="Attach a note or enter the request. Your readiness report comes back in about a minute."
          />
          <ol className="m-0 mt-10 flex list-none flex-col gap-7 p-0">
            {STEPS.map((step, i) => (
              <li key={step.title} className="flex items-start gap-5">
                <span
                  aria-hidden="true"
                  className={cn(
                    "flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-[10px] border border-[color:var(--nd-blue-border)] bg-[var(--nd-blue-dim)] text-[13px] font-bold",
                    accent,
                  )}
                >
                  {String(i + 1).padStart(2, "0")}
                </span>
                <div>
                  <h3 className="m-0 mb-1.5 text-base font-bold leading-[1.4] tracking-[-0.01em]">
                    {step.title}
                  </h3>
                  <p className={cn("m-0 text-sm leading-[1.65]", muted)}>
                    {step.body}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        </div>

        <div
          className={cn(
            "relative min-w-0 overflow-hidden rounded-2xl border bg-[var(--nd-card)] p-5 sm:p-9",
            border,
          )}
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-20 -right-20 h-[280px] w-[280px] rounded-full bg-[radial-gradient(circle,var(--nd-glow)_0%,transparent_70%)]"
          />
          <NotePreview />
        </div>
      </div>
    </section>
  );
}

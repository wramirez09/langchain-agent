import { cn } from "@/utils/cn";
import { SectionIntro, accent, border, muted } from "./shared";

// KFF (2024 Medicare Advantage data) and the AMA 2025 Prior Authorization
// Physician Survey. Keep the source links below in step with these numbers.
const STATS = [
  {
    stat: "53M",
    title: "A System Overloaded",
    body: "Nearly 53 million prior authorization requests went to Medicare Advantage insurers in 2024, up from 49.8 million in 2023.",
  },
  {
    stat: "81%",
    title: "Denials That Don't Hold Up",
    body: "Only 11.5% of denied requests were appealed in 2024, but 80.7% of those appeals overturned the original denial.",
  },
  {
    stat: "13 hrs",
    title: "Time Taken From Patients",
    body: "Physicians and their staff spend 13 hours a week on prior authorization, and 94% of physicians say it contributes to burnout.",
  },
];

const sourceLink = cn("underline", muted);

export function Problem() {
  return (
    <section
      id="problem"
      className="scroll-mt-[88px] bg-[var(--nd-bg2)] px-6 py-24"
    >
      <div className="mx-auto max-w-[1100px]">
        <SectionIntro
          eyebrow="The Problem"
          title="Prior Authorization Is Broken"
          lead="A system meant to manage costs now stands between patients and care — and the paperwork lands on your team."
        />
        <div
          className={cn(
            "mt-14 grid grid-cols-1 gap-px overflow-hidden rounded-2xl border bg-[var(--nd-border)] md:grid-cols-3",
            border,
          )}
        >
          {STATS.map((s) => (
            <div key={s.stat} className="bg-[var(--nd-card)] p-8 sm:p-10">
              <div
                className={cn(
                  "text-[40px] font-extrabold leading-none tracking-[-0.03em]",
                  accent,
                )}
              >
                {s.stat}
              </div>
              <h3 className="mb-2.5 mt-[18px] text-lg font-bold leading-[1.35] tracking-[-0.01em]">
                {s.title}
              </h3>
              <p className={cn("m-0 text-sm leading-[1.65]", muted)}>
                {s.body}
              </p>
            </div>
          ))}
        </div>
        <p className={cn("m-0 mt-7 text-xs leading-[1.5]", muted)}>
          Sources:{" "}
          <a
            href="https://www.kff.org/medicare/medicare-advantage-insurers-made-nearly-53-million-prior-authorization-determinations-in-2024/"
            className={sourceLink}
            target="_blank"
            rel="noopener noreferrer"
          >
            KFF, Medicare Advantage prior authorization, 2024 data
          </a>{" "}
          ·{" "}
          <a
            href="https://www.ama-assn.org/press-center/ama-press-releases/ama-survey-prior-authorization-reform-pledge-falls-short-physicians"
            className={sourceLink}
            target="_blank"
            rel="noopener noreferrer"
          >
            AMA Prior Authorization Physician Survey, 2025
          </a>
        </p>
      </div>
    </section>
  );
}

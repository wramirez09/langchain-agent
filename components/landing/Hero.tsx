import Link from "next/link";
import { cn } from "@/utils/cn";
import { ReportPreview } from "./ReportPreview";
import {
  LINKS,
  OkTick,
  accent,
  btnPrimary,
  btnSecondary,
  muted,
  plural,
} from "./shared";

export function Hero({ screenings }: { screenings: number }) {
  const trust = [
    `${plural(screenings, "free screening")} every month`,
    "No credit card required",
  ];

  return (
    <section
      id="top"
      className="relative overflow-hidden px-6 pb-[104px] pt-24 text-center"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-[120px] left-1/2 h-[720px] w-[1100px] -translate-x-1/2 bg-[radial-gradient(ellipse_at_50%_30%,var(--nd-glow)_0%,transparent_70%)]"
      />
      <div className="relative mx-auto max-w-[1100px]">
        <div
          className={cn("nd-eyebrow inline-flex items-center gap-2", accent)}
        >
          <span
            aria-hidden="true"
            className="h-1.5 w-1.5 rounded-full bg-[var(--nd-blue)] [box-shadow:0_0_6px_var(--nd-blue)]"
          />
          Free plan · No credit card required
        </div>

        <h1 className="mx-auto mb-6 mt-7 max-w-[880px] text-[clamp(40px,5.6vw,72px)] font-extrabold leading-[1.08] tracking-[-0.03em]">
          <span className="inline-block">Catch What&apos;s Missing</span>{" "}
          <span className="nd-grad-text inline-block">
            Before the Payer Does.
          </span>
        </h1>

        <p
          className={cn(
            "mx-auto my-0 max-w-[600px] text-lg leading-[1.7]",
            muted,
          )}
        >
          NoteDoctor.AI screens each prior authorization against Medicare and
          commercial payer criteria and flags missing documentation before you
          submit — so you can focus on care, not paperwork.
        </p>

        <div className="mt-10 flex flex-wrap justify-center gap-3.5">
          <Link
            href={LINKS.signUp}
            className={cn(btnPrimary, "h-[50px] px-[30px] text-[15px]")}
          >
            Sign Up Free
          </Link>
          <a
            href="#how"
            className={cn(
              btnSecondary,
              "h-[50px] px-6 text-[15px] font-medium",
            )}
          >
            See how it works →
          </a>
        </div>

        <ul
          className={cn(
            "m-0 mt-7 flex list-none flex-wrap justify-center gap-x-[26px] gap-y-2.5 p-0 text-[13px] font-medium leading-[1.5]",
            muted,
          )}
        >
          {trust.map((item) => (
            <li key={item} className="flex items-center gap-2">
              <OkTick />
              {item}
            </li>
          ))}
        </ul>

        <ReportPreview />
      </div>
    </section>
  );
}

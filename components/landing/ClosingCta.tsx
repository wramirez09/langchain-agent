import Link from "next/link";
import { cn } from "@/utils/cn";
import { LINKS, linkFocus } from "./shared";

/** Closing call to action. Always dark, in both themes. */
export function ClosingCta() {
  return (
    <section className="px-6 pb-24">
      <div className="relative mx-auto max-w-[1100px] overflow-hidden rounded-3xl border border-[rgba(255,255,255,0.08)] bg-[linear-gradient(135deg,#0d1a3a_0%,#0c1020_100%)] text-[#f0f4ff]">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-20 -top-[140px] h-[440px] w-[560px] bg-[radial-gradient(ellipse_at_50%_50%,rgba(59,130,246,0.22)_0%,transparent_70%)]"
        />
        <div className="relative flex flex-wrap items-center justify-between gap-8 px-6 py-10 sm:px-12 sm:py-14">
          <div className="min-w-0 max-w-[560px] flex-[1_1_420px]">
            <p className="nd-eyebrow m-0 mb-3.5 text-[#60a5fa]">Get started</p>
            <h2 className="m-0 mb-3 text-[clamp(26px,3vw,36px)] font-extrabold leading-[1.15] tracking-[-0.025em]">
              Ready to Start Delivering Care Faster?
            </h2>
            <p className="m-0 text-base leading-[1.65] text-[rgba(240,244,255,0.66)]">
              Create a free account in minutes. No credit card, no commitment —
              upgrade only when you need more.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Link
              href={LINKS.signUp}
              className={cn(
                "inline-flex h-[50px] items-center justify-center rounded-[9px] bg-[#2563eb] px-[30px] text-[15px] font-semibold text-white no-underline transition-colors hover:bg-[#1d4ed8] [box-shadow:0_0_32px_rgba(59,130,246,0.35)]",
                linkFocus,
              )}
            >
              Sign Up Free
            </Link>
            <Link
              href={LINKS.signIn}
              className={cn(
                "inline-flex h-[50px] items-center justify-center rounded-[9px] border border-[rgba(255,255,255,0.16)] bg-[rgba(255,255,255,0.04)] px-6 text-[15px] font-semibold text-[#f0f4ff] no-underline transition-colors hover:bg-[rgba(255,255,255,0.08)]",
                linkFocus,
              )}
            >
              Sign In
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}

import { Check } from "lucide-react";
import { cn } from "@/utils/cn";

/**
 * Pieces shared by the landing sections. Colours come from the scoped
 * `--nd-*` variables in app/globals.css (`.nd-landing`), never from the app's
 * shadcn tokens. See that block for why.
 */

export const LINKS = {
  signUp: "/auth/sign-up",
  signIn: "/auth/login",
  apiDocs: "/api/v1/docs",
  terms: "/legal/terms-of-service",
  privacy: "/legal/privacy-policy",
  contact: "https://notedoctor.ai/contact",
  mcpGuide: "https://notedoctor.ai/developers/mcp",
} as const;

export type FreeLimits = {
  screenings: number;
  lookups: number;
  followups: number;
};

/** "1 screening" / "10 screenings". */
export function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

export const text = "text-[color:var(--nd-text)]";
export const muted = "text-[color:var(--nd-muted)]";
export const accent = "text-[color:var(--nd-blue-mid)]";
export const border = "border-[color:var(--nd-border)]";

const focusRing =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563eb]";

/** Filled blue button. #2563eb in both themes (white on it is 5.2:1). */
export const btnPrimary = cn(
  "inline-flex items-center justify-center rounded-[9px] bg-[#2563eb] font-semibold text-white no-underline",
  "[box-shadow:var(--nd-btn-glow)] transition-colors hover:bg-[#1d4ed8]",
  focusRing,
);

/** Quiet outlined button on the page surface. */
export const btnSecondary = cn(
  "inline-flex items-center justify-center rounded-[9px] border no-underline",
  border,
  text,
  "bg-[var(--nd-surface)] transition-colors hover:border-[color:var(--nd-blue-border)]",
  focusRing,
);

export const linkFocus = focusRing;

export function Eyebrow({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <p className={cn("nd-eyebrow m-0 mb-3.5", accent, className)}>{children}</p>
  );
}

/** Pill with a glowing dot: hero eyebrow and the Developers label. */
export function Pill({ children }: { children: React.ReactNode }) {
  return (
    <div
      className={cn(
        "nd-eyebrow inline-flex items-center gap-2 rounded-full border px-4 py-1.5",
        "border-[color:var(--nd-blue-border)] bg-[var(--nd-blue-dim)]",
        accent,
      )}
    >
      <span
        aria-hidden="true"
        className="h-1.5 w-1.5 rounded-full bg-[var(--nd-blue)] [box-shadow:0_0_6px_var(--nd-blue)]"
      />
      {children}
    </div>
  );
}

/** Eyebrow + H2 + lead paragraph that opens most sections. */
export function SectionIntro({
  eyebrow,
  title,
  lead,
}: {
  eyebrow: string;
  title: React.ReactNode;
  lead: string;
}) {
  return (
    <>
      <Eyebrow>{eyebrow}</Eyebrow>
      <h2 className="m-0 mb-4 text-[clamp(28px,3.5vw,44px)] font-extrabold leading-[1.12] tracking-[-0.025em]">
        {title}
      </h2>
      <p className={cn("m-0 max-w-[520px] text-base leading-[1.65]", muted)}>
        {lead}
      </p>
    </>
  );
}

/** Green circled tick used in the hero trust row. */
export function OkTick() {
  return (
    <span
      aria-hidden="true"
      className="inline-flex h-[18px] w-[18px] items-center justify-center rounded-full border border-[color:var(--nd-ok-border)] bg-[var(--nd-ok-dim)] text-[color:var(--nd-ok)]"
    >
      <Check size={10} strokeWidth={3} />
    </span>
  );
}

/** Blue tick bullet used in the pricing lists. */
export function ListTick() {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "mt-px inline-flex h-[18px] w-[18px] flex-shrink-0 items-center justify-center rounded-full bg-[var(--nd-blue-dim)]",
        accent,
      )}
    >
      <Check size={10} strokeWidth={2.5} />
    </span>
  );
}

/** macOS-style traffic lights for the always-dark panels. */
export function WindowDots() {
  return (
    <>
      <span
        aria-hidden="true"
        className="h-2.5 w-2.5 rounded-full bg-[#ff5f57]"
      />
      <span
        aria-hidden="true"
        className="h-2.5 w-2.5 rounded-full bg-[#febc2e]"
      />
      <span
        aria-hidden="true"
        className="h-2.5 w-2.5 rounded-full bg-[#28c840]"
      />
    </>
  );
}

/** Tailwind's default mono stack: ui-monospace, SFMono-Regular, Menlo, … */
export const mono = "font-mono";
